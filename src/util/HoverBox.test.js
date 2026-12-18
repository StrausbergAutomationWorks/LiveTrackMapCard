import { describe, it, expect, jest } from '@jest/globals';
import L from 'leaflet';
import { ARROW, EDGE_PAD, HoverBox, obstaclesOf, placeBox } from './HoverBox.js';

const BOX = { w: 178, h: 216 }, VIEW = { w: 1147, h: 1014 }, GAP = 34;
const inside = (p, box = BOX, view = VIEW) => p.x >= 0 && p.y >= 0 && p.x + box.w <= view.w && p.y + box.h <= view.h;

describe('placeBox: the hover box stays on the map', () => {
  it('above the marker, centred, when it fits there', () => {
    expect(placeBox({ x: 600, y: 600 }, GAP, BOX, VIEW)).toMatchObject({ side: 'top', x: 511, y: 600 - GAP - ARROW - 216, tip: 0 });
  });

  it('below it near the top: the flight and the route were cut off there (2026-12-17)', () => {
    const p = placeBox({ x: 600, y: 60 }, GAP, BOX, VIEW);
    expect(p).toMatchObject({ side: 'bottom', y: 60 + GAP + ARROW });
    expect(inside(p)).toBe(true);
  });

  it('slides along the edge, and the arrow stays on the marker', () => {
    const right = placeBox({ x: 1130, y: 600 }, GAP, BOX, VIEW);
    expect(right.x + BOX.w).toBe(VIEW.w - EDGE_PAD);
    expect(right.x + BOX.w / 2 + right.tip).toBeLessThanOrEqual(1130);
    expect(right.tip).toBeGreaterThan(0);
    expect(placeBox({ x: 20, y: 600 }, GAP, BOX, VIEW)).toMatchObject({ x: EDGE_PAD, side: 'top' });
    expect(placeBox({ x: 80, y: 600 }, GAP, BOX, VIEW).tip).toBe(80 - (EDGE_PAD + 89));
  });

  it('beside it on a map too low for either', () => {
    const view = { w: 900, h: 300 };
    const p = placeBox({ x: 450, y: 150 }, GAP, BOX, view);
    expect(p.side).toBe('right');
    expect(inside(p, BOX, view)).toBe(true);
    expect(placeBox({ x: 850, y: 150 }, GAP, BOX, view).side).toBe('left');
  });

  it('wholly on the map from anywhere on it', () => {
    for (let x = 0; x <= VIEW.w; x += 13) {
      for (let y = 0; y <= VIEW.h; y += 13) expect([x, y, inside(placeBox({ x, y }, GAP, BOX, VIEW))]).toEqual([x, y, true]);
    }
  });

  it('clear of what lies over the map', () => {
    const button = { x0: 1096, y0: 10, x1: 1137, y1: 52 };
    expect(placeBox({ x: 1100, y: 270 }, GAP, BOX, VIEW).side).toBe('top');
    expect(placeBox({ x: 1100, y: 270 }, GAP, BOX, VIEW, [button]).side).toBe('bottom');
  });

  it('a box larger than the map shows its start', () => {
    expect(placeBox({ x: 60, y: 60 }, GAP, BOX, { w: 120, h: 120 })).toMatchObject({ x: EDGE_PAD });
  });
});

/**
 * @param {number} w
 * @param {number} h
 * @returns {{map: L.Map, div: HTMLElement}}
 */
function mapOf(w, h) {
  const div = document.createElement('div');
  Object.defineProperty(div, 'clientWidth', { value: w });
  Object.defineProperty(div, 'clientHeight', { value: h });
  div.getBoundingClientRect = () => ({ left: 100, top: 50, right: 100 + w, bottom: 50 + h, width: w, height: h });
  document.body.appendChild(div);
  return { map: L.map(div, { center: [54.7, 20.5], zoom: 7, fadeAnimation: false, zoomAnimation: false, attributionControl: false }), div };
}

describe('HoverBox on a real Leaflet map', () => {
  it('opens on the side with room and says so to the stylesheet', () => {
    const { map } = mapOf(1000, 800);
    const size = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(216);
    const width = jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(178);
    try {
      for (const [y, side] of [[500, 'top'], [60, 'bottom']]) {
        const marker = L.marker(map.containerPointToLatLng([500, y])).addTo(map);
        const box = new HoverBox({ direction: 'top', gap: 34 });
        box.setContent(() => 'CES788<br>Airbus A350-900');
        marker.bindTooltip(box);
        marker.openTooltip();
        const el = box.getElement();
        expect(el.innerHTML).toBe('CES788<br>Airbus A350-900');
        expect([...el.classList].filter((c) => /-(top|bottom|left|right)$/.test(c))).toEqual([`leaflet-tooltip-${side}`]);
        expect(el.style.getPropertyValue('--ltmc-tip')).toBe('0px');
        const at = L.DomUtil.getPosition(el), m = map.latLngToLayerPoint(marker.getLatLng());
        expect(at.y - m.y).toBe(side === 'top' ? -34 - 216 : 34);   // the stylesheet's 6 px margin is on top of this
        marker.remove();
      }
    } finally {
      size.mockRestore();
      width.mockRestore();
      map.remove();
    }
  });

  it('the controls and the overview panel are obstacles, in the map container\'s pixels; a hidden one is not', () => {
    const { map, div } = mapOf(1000, 800);
    const rect = (l, t, w, h) => () => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h });
    const [a, b, o] = ['leaflet-control', 'leaflet-control', ''].map((c) => Object.assign(document.createElement('div'), { className: c }));
    for (const el of div.querySelectorAll('.leaflet-control')) el.remove();
    a.getBoundingClientRect = rect(1040, 60, 40, 40);
    b.getBoundingClientRect = rect(0, 0, 0, 0);
    o.id = 'overview';
    o.getBoundingClientRect = rect(112, 62, 320, 180);
    div.append(a, b);
    document.body.appendChild(o);
    expect(obstaclesOf(div)).toEqual([{ x0: 940, y0: 10, x1: 980, y1: 50 }, { x0: 12, y0: 12, x1: 332, y1: 192 }]);
    // A phone: the panel is a sheet inside it, and the element itself has no size.
    const sheet = Object.assign(document.createElement('div'), { className: 'sheet' });
    o.getBoundingClientRect = rect(112, 850, 0, 0);
    sheet.getBoundingClientRect = rect(100, 450, 1000, 400);
    o.attachShadow({ mode: 'open' }).append(sheet);
    expect(obstaclesOf(div)[1]).toEqual({ x0: 0, y0: 400, x1: 1000, y1: 800 });
    o.remove();
    map.remove();
  });
});
