import Entity from './Entity.js';
import { jest, describe, it, expect } from '@jest/globals';

jest.mock('./Circle.js');
jest.mock('./GeoJson.js');
jest.mock('../util/Logger.js');
jest.mock('../configs/EntityConfig.js');
jest.mock('./EntityHistoryManager.js');

const noop = jest.fn();

// 06_MAP_CONTRACT.md D4a-state, D2 `course_source`, D3's ring (2026-12-03): what an Entity writes for a threat.
/**
 * An Entity for a made-up threat.
 * @param {object} extra attributes over the defaults
 * @param {{arrowAttribute: (string|null)}} options
 * @returns {object}
 */
function makeEntity(extra = {}, { arrowAttribute = null } = {}) {
  const attributes = { friendly_name: 'X', entity_picture: '/t/drone_piston.svg', latitude: 50.0, longitude: 30.0,
    map_layer: 'air_warfare', course_deg: 120, ...extra };
  const hass = {
    states: { 'geo_location.t': { state: '1.0', attributes } },
    formatEntityState: jest.fn(() => 'STATE'),
    formatEntityAttributeValue: jest.fn(() => 'ATTR'),
    hassUrl: jest.fn(u => u),
  };
  const config = {
    id: 'geo_location.t', display: 'marker', attribute: 'marker_label',
    prefix: '', suffix: '', label: null, size: 60, color: 'transparent',
    zIndexOffset: 0, tapAction: {}, css: '', pillCalloutMinZoom: 15,
    positionUpdateThreshold: 10, circleConfig: {}, geoJsonConfig: {},
    rotationAttribute: null, rotationTransition: 0, arrowAttribute,
  };
  const map = { distance: jest.fn(() => 0), getZoom: jest.fn(() => 10) };
  const entity = new Entity(config, hass, map, noop, noop, noop, false);
  return { entity, hass, attributes };
}
const html = (entity) => entity.createMapMarker().options.icon.options.html;

describe('the marker element of a threat', () => {
  it('carries its look', () => {
    const out = html(makeEntity({ marker_state: 'lost', course_source: 'presumed' }).entity);
    expect(out).toContain('state="lost"');
    expect(out).not.toContain('course-presumed');
    expect(out).toContain('picture-arrow="true"');
    expect(out).toContain('no-course=""');
  });

  it('its arrow is its course_deg, unless the dashboard names an attribute', () => {
    expect(html(makeEntity().entity)).toContain('arrow="120"');
    expect(html(makeEntity({ heading_deg: 300 }, { arrowAttribute: 'heading_deg' }).entity)).toContain('arrow="300"');
  });

  it('a reported course: no arrow on the marker (the picture turns to it)', () => {
    expect(html(makeEntity({ course_source: 'reported' }).entity)).toContain('picture-arrow=""');
  });

  it('an aircraft is untouched: no arrow, no look', () => {
    const out = html(makeEntity({ map_layer: 'air' }).entity);
    expect(out).toContain('arrow=""');
    expect(out).toContain('picture-arrow=""');
    expect(out).toContain('state=""');
  });
});

describe('a changed look is written in place, never a rebuild', () => {
  /**
   * An Entity whose marker exists, as after the first draw.
   * @param {object} extra attributes over the defaults
   * @returns {object}
   */
  function withLiveMarker(extra) {
    const made = makeEntity(extra);
    const real = made.entity.createMapMarker();
    const el = { setAttribute: jest.fn() };
    const root = { querySelector: jest.fn(() => el) };
    const fake = { options: real.options, getElement: jest.fn(() => root), remove: jest.fn(), setLatLng: jest.fn(),
      getLatLng: jest.fn(() => made.entity.latLng) };
    made.entity.marker = fake;
    made.entity._lastSetLatLng = made.entity.latLng;
    made.entity._currentPlaceIcon = made.entity.placeIcon;
    made.entity._currentTitle = made.entity.title;
    const createSpy = jest.spyOn(made.entity, 'createMapMarker');
    return { ...made, fake, el, createSpy };
  }
  const calls = (el, n) => el.setAttribute.mock.calls.filter(([k]) => k === n);

  it('lost, then eliminated: the state and the arrow follow', async () => {
    const { entity, attributes, el, createSpy } = withLiveMarker({ course_source: 'presumed' });
    attributes.marker_state = 'lost';
    await entity.update();
    expect(calls(el, 'state')).toEqual([['state', 'lost']]);
    attributes.marker_state = 'eliminated';
    await entity.update();
    expect(calls(el, 'state')).toEqual([['state', 'lost'], ['state', 'eliminated']]);
    expect(calls(el, 'picture-arrow')).toEqual([['picture-arrow', '']]);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('nothing changed, nothing written', async () => {
    const { entity, el } = withLiveMarker({ course_source: 'presumed' });
    await entity.update();
    for (const n of ['state', 'no-course', 'picture-arrow']) expect(calls(el, n)).toEqual([]);
  });

  it('the ring follows the attribute: drawn, then gone', async () => {
    const { entity, attributes } = withLiveMarker({});
    const sync = jest.spyOn(entity._ring, 'sync').mockImplementation(() => {});
    attributes.position_confidence_m = 4000;
    await entity.update();
    expect(sync).toHaveBeenLastCalledWith(entity.map, entity.marker, 4000);
    delete attributes.position_confidence_m;
    await entity.update();
    expect(sync).toHaveBeenLastCalledWith(entity.map, entity.marker, null);
  });

  it('removing the entity removes its ring', () => {
    const { entity } = withLiveMarker({});
    const rm = jest.spyOn(entity._ring, 'remove');
    entity.remove();
    expect(rm).toHaveBeenCalled();
  });

  // D4k (2026-12-06): the trail, the destination line and the fade follow the attributes.
  it('the lines are synced on every update, with the attributes as they are', async () => {
    const { entity, attributes } = withLiveMarker({});
    const sync = jest.spyOn(entity._lines, 'sync').mockImplementation(() => {});
    attributes.marker_trail = [[49.9, 29.9]];
    await entity.update();
    expect(sync).toHaveBeenLastCalledWith(entity.map, entity.marker, attributes);
    expect(sync.mock.lastCall[2].marker_trail).toEqual([[49.9, 29.9]]);
  });

  it('removing or hiding the entity removes its lines', () => {
    const a = withLiveMarker({});
    const rm = jest.spyOn(a.entity._lines, 'remove');
    a.entity.remove();
    expect(rm).toHaveBeenCalled();
    const b = withLiveMarker({});
    const rm2 = jest.spyOn(b.entity._lines, 'remove');
    b.entity.hide();
    expect(rm2).toHaveBeenCalled();
  });

  it('a fade is written on the marker element, which keeps it in the DOM', async () => {
    const fade = { from: '2027-01-15T08:05:00Z', until: '2027-01-15T09:00:00Z', min: 0.2 };
    expect(html(makeEntity({ marker_fade: fade }).entity)).toContain('fade="true"');
    expect(html(makeEntity().entity)).toContain('fade=""');
    const { entity, attributes, el } = withLiveMarker({});
    jest.spyOn(entity._lines, 'sync').mockImplementation(() => {});
    attributes.marker_fade = fade;
    await entity.update();
    expect(calls(el, 'fade')).toEqual([['fade', 'true']]);
  });
});
