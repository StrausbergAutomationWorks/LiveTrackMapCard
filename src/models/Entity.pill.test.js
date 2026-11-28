import Entity from './Entity.js';
import { FALLBACK_MARKER_COLOR } from '../configs/EntityConfig.js';
import { jest, describe, it, expect } from '@jest/globals';

jest.mock('./Circle.js');
jest.mock('./GeoJson.js');
jest.mock('../util/Logger.js');
jest.mock('./EntityHistoryManager.js');

const noop = jest.fn();
const ID = 'geo_location.ns_train_3666_28';

// `marker_shape: "pill"` (06_MAP_CONTRACT.md D4a-pill, 2026-11-28): an emitter asks for a pill; the card draws
// it in the emitter's own colours. The icon box stays `size` square: the marker centres the pill on it.
/**
 * An NS Intercity: blue fill, black ring, a line label, optionally a shape.
 * @param {{configuredColor?: string|null, shape?: *}} [opts]
 * @returns {{entity: Entity, hass: object}}
 */
function makeEntity({ configuredColor = null, shape } = {}) {
  const attributes = { friendly_name: 'X', latitude: 52.09, longitude: 5.11, marker_label: 'IC19',
    marker_color: '#0067B3', marker_ring_color: '#000000' };
  if (shape !== undefined) attributes.marker_shape = shape;
  const hass = {
    states: { [ID]: { state: '1.0', attributes } },
    formatEntityState: jest.fn(() => 'STATE'),
    formatEntityAttributeValue: jest.fn(() => 'IC19'),
    hassUrl: jest.fn(u => u),
  };
  const config = {
    id: ID, display: 'attribute', attribute: 'marker_label',
    prefix: '', suffix: '', label: null, size: 28,
    configuredColor, color: configuredColor ?? FALLBACK_MARKER_COLOR,
    zIndexOffset: 0, tapAction: {}, css: '', pillCalloutMinZoom: 15,
    positionUpdateThreshold: 10, circleConfig: {}, geoJsonConfig: {},
    rotationAttribute: null, rotationTransition: 0,
  };
  const map = { distance: jest.fn(() => 0), getZoom: jest.fn(() => 10) };
  return { entity: new Entity(config, hass, map, noop, noop, noop, false), hass };
}

describe('marker_shape "pill" reaches the marker', () => {
  it('in the styling and in the marker html', () => {
    const { entity } = makeEntity({ shape: 'pill' });
    expect(entity.markerStyling.shape).toBe('pill');
    expect(entity.createMapMarker().options.icon.options.html).toMatch(/\sshape="pill"/);
  });

  it('the icon box stays size x size, anchored at its centre', () => {
    const { entity } = makeEntity({ shape: 'pill' });
    const o = entity.createMapMarker().options.icon.options;
    expect(o.iconSize).toEqual([28, 28]);
    expect(o.iconAnchor).toEqual([14, 14]);
  });

  it('dropped under a dashboard color, with the rest of the emitter set', () => {
    const { entity } = makeEntity({ shape: 'pill', configuredColor: '#00FF00' });
    expect(entity.markerStyling.shape).toBe('');
  });

  it('any other spelling: the disc', () => {
    for (const shape of ['Pill', 'pill ', 'stadium']) {
      const { entity } = makeEntity({ shape });
      expect(entity.markerStyling.shape).toBe('');
    }
  });
});
