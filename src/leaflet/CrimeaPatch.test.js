import { describe, expect, it, jest } from "@jest/globals";
import { borderHalfWidth, closeOver, concerns, decode, drawPatched, LABEL, markLettering, markLine, MIN_ZOOM, project,
  usesOsmStandard } from "./CrimeaPatch.js";
import { CRIMEA_LINE } from "./crimeaLine.js";
import TileLayer from "./TileLayer.js";

const SIZE = 256;
const tileOf = (lat, lng, z) => {
  const [x, y] = project(lat, lng, z);
  return { x: Math.floor(x / SIZE), y: Math.floor(y / SIZE), z };
};
const PEREKOP = [46.155, 33.63];

/**
 * A one-colour picture.
 * @param {Array<number>} rgb colour
 * @returns {{data: Uint8ClampedArray}} pixels
 */
function plain(rgb) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { data };
}
const at = (image, x, y) => [...image.data.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];

describe("which tiles", () => {
  it("only OpenStreetMap's standard tiles", () => {
    expect(usesOsmStandard("https://tile.openstreetmap.org/{z}/{x}/{y}.png")).toBe(true);
    expect(usesOsmStandard("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png")).toBe(true);
    for (const u of ["https://tile.openstreetmap.de/{z}/{x}/{y}.png", "https://tile.example.com/{z}/{x}/{y}.png",
      "https://evil.org/?u=https://tile.openstreetmap.org/{z}/{x}/{y}.png", "", null]) expect(usesOsmStandard(u)).toBe(false);
  });

  it("the border from zoom 5, the label at 5 and 6, and nowhere else", () => {
    for (const z of [5, 8, 12, 16]) expect(concerns(tileOf(...PEREKOP, z))).toBe(true);
    expect(concerns(tileOf(...PEREKOP, MIN_ZOOM - 1))).toBe(false);
    expect(concerns(tileOf(LABEL.lat, LABEL.lng, 6))).toBe(true);
    for (const [la, lo] of [[41.88, -87.63], [50.45, 30.52], [44.6, 33.5], [56.15, 10.2], [55.75, 37.6]]) {
      expect(concerns(tileOf(la, lo, 10))).toBe(false);
    }
  });

  it("the line runs west to east between the two seas, in no tile of the Kerch Strait", () => {
    const p = decode(CRIMEA_LINE);
    expect(p).toHaveLength(467);
    expect(p[0]).toEqual([45.82664, 32.7727]);
    expect(p[466]).toEqual([45.79173, 35.23342]);
    expect(Math.min(...p.map((q) => q[0]))).toBeGreaterThan(45.75);
    expect(concerns(tileOf(45.3, 36.6, 11))).toBe(false);
  });
});

describe("closing over", () => {
  it("the marked strip takes the colours on either side, and nothing else changes", () => {
    const im = plain([200, 220, 180]);
    for (let y = 0; y < SIZE; y++) for (let x = 128; x < SIZE; x++) im.data.set([170, 211, 223, 255], (y * SIZE + x) * 4);
    for (let x = 0; x < SIZE; x++) for (let y = 98; y <= 102; y++) im.data.set([140, 90, 150, 255], (y * SIZE + x) * 4);
    const mask = new Uint8Array(SIZE * SIZE);
    markLine(mask, [[-5, 100.5], [261, 100.5]], borderHalfWidth(9));
    closeOver(im, mask);
    expect(at(im, 40, 100)).toEqual([200, 220, 180]);
    expect(at(im, 220, 100)).toEqual([170, 211, 223]);
    expect(at(im, 40, 90)).toEqual([200, 220, 180]);
    expect(mask.reduce((a, b) => a + b, 0)).toBeLessThan(SIZE * 10);
  });

  it("marks purple lettering only where allowed, and neither a works area, a road nor the border over water", () => {
    const im = plain([242, 239, 233]);
    const put = (x, rgb) => im.data.set([...rgb, 255], (50 * SIZE + x) * 4);
    put(20, [141, 97, 139]);      // lettering
    put(60, [235, 219, 232]);     // a works area
    put(100, [250, 178, 156]);    // a road
    put(140, [157, 144, 183]);    // the border over water
    put(200, [141, 97, 139]);     // lettering, out of bounds
    const mask = new Uint8Array(SIZE * SIZE);
    markLettering(im, mask, (x) => x < 180);
    expect([20, 60, 100, 140, 200].map((x) => mask[50 * SIZE + x])).toEqual([1, 0, 0, 0, 0]);
    expect(mask.reduce((a, b) => a + b, 0)).toBe(25);
  });
});

describe("the tile", () => {
  /**
   * A stand-in 2D context over one-colour pixels.
   * @returns {object} context
   */
  function context() {
    const im = plain([242, 239, 233]);
    const ctx = { said: [], put: null };
    for (const f of ["drawImage", "save", "restore", "setLineDash", "beginPath", "lineTo", "moveTo", "stroke", "strokeText"]) ctx[f] = jest.fn();
    ctx.getImageData = () => im;
    ctx.putImageData = (i) => { ctx.put = i; };
    ctx.fillText = (t) => ctx.said.push(t);
    return ctx;
  }

  it("writes the Ukrainian label at zoom 5 and 6 only, and an oblast's dashed line at each", () => {
    for (const z of [5, 6, 7, 12]) {
      const ctx = context();
      drawPatched(ctx, {}, tileOf(...PEREKOP, z));
      expect(ctx.said).toEqual(z <= 6 ? ["Автономна", "Республіка", "Крим"] : []);
      expect(ctx.setLineDash).toHaveBeenCalledTimes(1);
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
      expect(ctx.put).not.toBeNull();
    }
  });

  it("asks for the tile with the layer's referrer policy, as Leaflet does: OpenStreetMap refuses without a referrer", () => {
    const made = [];
    const Real = globalThis.Image;
    globalThis.Image = class { constructor() { made.push(this); } };
    try {
      const layer = new TileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { crimeaPatch: true, referrerPolicy: "origin-when-cross-origin" });
      Object.assign(layer, { _tileZoom: 8, _getZoomForUrl: () => 8 }).createTile(tileOf(...PEREKOP, 8), () => {});
    } finally {
      globalThis.Image = Real;
    }
    expect(made).toHaveLength(1);
    expect(made[0].referrerPolicy).toBe("origin-when-cross-origin");
    expect(made[0].crossOrigin).toBe("anonymous");
  });

  it("a canvas only where needed and only with the option; every other tile is Leaflet's own image", () => {
    const layer = (o) => Object.assign(new TileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", o), { _tileZoom: 8, _getZoomForUrl: () => 8 });
    const c = tileOf(...PEREKOP, 8);
    const canvas = layer({ crimeaPatch: true }).createTile(c, () => {});
    expect(canvas.tagName).toBe("CANVAS");
    expect(canvas.src).toBe(`https://tile.openstreetmap.org/8/${c.x}/${c.y}.png`);      // Redraw.js compares it
    expect(canvas.complete).toBe(false);
    expect(layer({ crimeaPatch: true }).createTile(tileOf(41.88, -87.63, 8), () => {}).tagName).toBe("IMG");
    expect(layer({}).createTile(c, () => {}).tagName).toBe("IMG");
  });
});
