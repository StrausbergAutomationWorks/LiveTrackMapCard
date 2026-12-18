import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import L from 'leaflet';
import { CLEARANCE, clearPlace, freeHeight } from './ClickBox.js';

// The map as it was seen 2026-12-17, 842 px wide: the overview panel, the zoom and locate buttons, the layers button.
const VIEW = { w: 842, h: 1129 }, PAD = { x: 16, y: 16 };
const PANEL = { x0: 12, y0: 12, x1: 372, y1: 212 }, ZOOM = { x0: 394, y0: 10, x1: 428, y1: 75 };
const LOCATE = { x0: 387, y0: 75, x1: 435, y1: 123 }, LAYERS = { x0: 784, y0: 10, x1: 832, y1: 58 };
const ALL = [PANEL, ZOOM, LOCATE, LAYERS];
const over = (b, o) => b.x < o.x1 && b.x + b.w > o.x0 && b.y < o.y1 && b.y + b.h > o.y0;
const clear = (b, obstacles = ALL, view = VIEW) => !obstacles.some((o) => over(b, o)) && b.x >= 0 && b.y >= 0
  && b.x + b.w <= view.w && b.y + b.h <= view.h;

describe('clearPlace: the click box is clear of what lies over the map', () => {
  it('stays where it is when nothing covers it', () => {
    expect(clearPlace({ x: 300, y: 400, w: 320, h: 400 }, VIEW, PAD, ALL)).toEqual({ x: 300, y: 400 });
  });

  it('comes inside the edges as Leaflet does it', () => {
    expect(clearPlace({ x: 700, y: 400, w: 320, h: 400 }, VIEW, PAD, ALL)).toEqual({ x: 842 - 320 - 16, y: 400 });
    expect(clearPlace({ x: 300, y: 900, w: 320, h: 400 }, VIEW, PAD, ALL)).toEqual({ x: 300, y: 1129 - 400 - 16 });
    expect(clearPlace({ x: 300, y: -90, w: 320, h: 400 }, VIEW, PAD, [])).toEqual({ x: 300, y: 16 });
  });

  it('the box that was seen behind the panel and the zoom buttons (2026-12-17)', () => {
    const box = { x: 258, y: 16, w: 328, h: 560 }, p = clearPlace(box, VIEW, PAD, ALL);
    expect(clear({ ...box, ...p })).toBe(true);
    expect(p).toEqual({ x: 372 + CLEARANCE, y: 123 + CLEARANCE });   // right of the panel, under the locate button
  });

  it('takes the shortest way', () => {
    const box = { x: 100, y: 190, w: 250, h: 300 };
    expect(clearPlace(box, VIEW, PAD, ALL)).toEqual({ x: 100, y: 212 + CLEARANCE });                  // just below the panel
    expect(clearPlace({ ...box, x: 365, y: 100 }, VIEW, PAD, [PANEL])).toEqual({ x: 372 + CLEARANCE, y: 100 });   // just beside it
  });

  it('is clear from anywhere, in a narrow window too', () => {
    for (const w of [1275, 842, 700, 620]) {
      const view = { w, h: 1129 }, obstacles = [PANEL, ZOOM, LOCATE, { ...LAYERS, x0: w - 58, x1: w - 10 }];
      for (let x = -200; x < w; x += 37) {
        for (let y = -300; y < 1129; y += 41) {
          const box = { x, y, w: 328, h: 560 }, p = clearPlace(box, view, PAD, obstacles);
          expect([w, x, y, clear({ ...box, ...p }, obstacles, view)]).toEqual([w, x, y, true]);
          expect(clearPlace({ ...box, ...p }, view, PAD, obstacles)).toEqual(p);           // and then it rests
        }
      }
    }
  });

  it('where nothing is clear it hides as little as it can, and rests', () => {
    const view = { w: 400, h: 400 }, o = [{ x0: 0, y0: 0, x1: 400, y1: 150 }], box = { x: 40, y: 20, w: 300, h: 330 };
    const p = clearPlace(box, view, PAD, o);
    expect(p).toEqual({ x: 40, y: 400 - 330 - 16 });
    expect(clearPlace({ ...box, ...p }, view, PAD, o)).toEqual(p);
  });

  it('a box larger than the map shows its start', () => {
    expect(clearPlace({ x: 60, y: 60, w: 300, h: 300 }, { w: 200, h: 200 }, PAD)).toEqual({ x: 16, y: 16 });
  });
});

describe('freeHeight: the room a box has', () => {
  it('the whole map beside a panel, less where the window is too narrow for both', () => {
    expect(freeHeight(330, { w: 1275, h: 1129 }, ALL)).toBe(1129);
    expect(freeHeight(330, VIEW, ALL)).toBe(1129);                              // between the locate and the layers button
    expect(freeHeight(330, { w: 712, h: 600 }, [PANEL, ZOOM, LOCATE])).toBe(600 - 123);   // right of the panel, under the buttons
    expect(freeHeight(330, { w: 620, h: 600 }, [PANEL, ZOOM, LOCATE])).toBe(600 - 212);   // under the panel
  });

  it('above the sheet that lies across a phone', () => {
    const phone = { w: 390, h: 700 }, sheet = { x0: 0, y0: 480, x1: 390, y1: 700 };
    expect(freeHeight(330, phone, [sheet, { x0: 10, y0: 10, x1: 44, y1: 75 }])).toBe(480);
    expect(freeHeight(330, phone, [sheet, { x0: 0, y0: 0, x1: 390, y1: 90 }])).toBe(390);
    expect(freeHeight(330, phone, [{ ...sheet, y0: 0 }])).toBe(0);
    expect(freeHeight(330, { w: 300, h: 500 }, [])).toBe(500);
  });
});

describe('a popup on a real Leaflet map', () => {
  let map, spies, panel;
  // The box as Leaflet has it, in the container's pixels.
  const boxOf = (popup) => {
    const p = map.layerPointToContainerPoint(L.DomUtil.getPosition(popup.getElement()));
    return { x: p.x + popup._containerLeft, y: p.y - popup._containerBottom - 560, w: 328, h: 560 };
  };
  const open = (x, y) => {
    const marker = L.marker(map.containerPointToLatLng([x, y])).addTo(map);
    marker.bindPopup('<b>Air China 907</b>', { maxWidth: 360, autoPanPadding: [16, 16] }).openPopup();
    return marker;
  };

  beforeEach(() => {
    const div = document.createElement('div');
    Object.defineProperty(div, 'clientWidth', { value: VIEW.w });
    Object.defineProperty(div, 'clientHeight', { value: VIEW.h });
    const rect = (o) => () => ({ left: o.x0, top: o.y0, right: o.x1, bottom: o.y1, width: o.x1 - o.x0, height: o.y1 - o.y0 });
    div.getBoundingClientRect = rect({ x0: 0, y0: 0, x1: VIEW.w, y1: VIEW.h });
    document.body.appendChild(div);
    map = L.map(div, { center: [54.7, 20.5], zoom: 7, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false, attributionControl: false, zoomControl: false });
    for (const o of [ZOOM, LAYERS]) div.append(Object.assign(document.createElement('div'), { className: 'leaflet-control', getBoundingClientRect: rect(o) }));
    div.append(Object.assign(document.createElement('ha-icon-button'), { getBoundingClientRect: rect(LOCATE) }));
    panel = Object.assign(document.createElement('div'), { id: 'overview', getBoundingClientRect: rect(PANEL) });
    document.body.appendChild(panel);
    spies = [jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(560), jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(328)];
    const panBy = map.panBy.bind(map);
    map.panBy = jest.fn((d) => panBy(d, { animate: false }));
  });

  afterEach(() => {
    spies.forEach((s) => s.mockRestore());
    map.remove();
    panel.remove();
    document.body.innerHTML = '';
  });

  it('opens clear of the panel and every button, from all over the map', () => {
    for (const [x, y] of [[420, 600], [60, 60], [400, 300], [800, 40], [200, 1100], [420, 1000]]) {
      const marker = open(x, y);
      expect([x, y, clear(boxOf(marker.getPopup()))]).toEqual([x, y, true]);
      marker.remove();
      map.setView([54.7, 20.5], 7, { animate: false });
    }
  });

  it('leaves the map alone when the box is clear already', () => {
    open(620, 800);
    expect(map.panBy).not.toHaveBeenCalled();
  });

  it('follows its marker, until the viewer drags the map', () => {
    const marker = open(620, 800);
    marker.setLatLng(map.containerPointToLatLng([420, 700]));              // it flew behind the panel
    expect(map.panBy).toHaveBeenCalledTimes(1);
    expect(clear(boxOf(marker.getPopup()))).toBe(true);
    marker.setLatLng(map.containerPointToLatLng([420, 700]));              // and again
    expect(map.panBy).toHaveBeenCalledTimes(2);
    expect(clear(boxOf(marker.getPopup()))).toBe(true);
    map.fire('dragstart');
    marker.setLatLng(map.containerPointToLatLng([300, 600]));
    marker.getPopup().update();
    expect(map.panBy).toHaveBeenCalledTimes(2);
    marker.closePopup().openPopup();                                        // a new opening starts again
    expect(map.panBy).toHaveBeenCalledTimes(3);
    expect(clear(boxOf(marker.getPopup()))).toBe(true);
  });

  it('gives up on a map that may not go there', () => {
    map.panBy = jest.fn(() => map.fire('moveend'));
    open(400, 300);
    expect(map.panBy).toHaveBeenCalledTimes(3);
  });

  it('does not start again while the map is moving, and looks again when it stops', () => {
    map.panBy = jest.fn();
    const marker = open(400, 300), popup = marker.getPopup();
    popup.update();
    popup.update();
    expect(map.panBy).toHaveBeenCalledTimes(1);
    map.fire('moveend');
    expect(map.panBy).toHaveBeenCalledTimes(2);
    marker.remove();
    map.fire('moveend');                                                    // closed meanwhile: nothing more
    expect(map.panBy).toHaveBeenCalledTimes(2);
  });

  it('autoPan: false is still no move', () => {
    const marker = L.marker(map.containerPointToLatLng([400, 300])).addTo(map);
    marker.bindPopup('x', { autoPan: false }).openPopup();
    expect(map.panBy).not.toHaveBeenCalled();
  });
});
