import Entity from './Entity.js';
import MapCardEntityMarker from '../components/MapCardEntityMarker.js';
import { jest, describe, it, expect } from '@jest/globals';

// 06_MAP_CONTRACT.md D4e (Live Track Weather item 310; Lee 2026-10-28: "a dot ... that when clicked gives the
// forecast"): a marker carrying `marker_info` opens it in a popup on click instead of the entity dialog.

jest.mock('./Circle.js');
jest.mock('./GeoJson.js');
jest.mock('../util/Logger.js');
jest.mock('../configs/EntityConfig.js');
jest.mock('./EntityHistoryManager.js');
jest.mock('lit', () => ({ LitElement: class {}, html: () => ({}), css: () => '' }));

const noop = jest.fn();

/**
 * @param {*} info the marker_info attribute, or undefined for none
 * @returns {{entity: Entity, hass: object}}
 */
function makeEntity(info) {
  const hass = {
    states: {
      'geo_location.p': {
        state: '1.0',
        attributes: {
          friendly_name: 'Longyearbyen forecast', latitude: 78.2232, longitude: 15.6267, marker_label: '1°',
          ...(info === undefined ? {} : { marker_info: info }),
        },
      },
    },
    formatEntityState: jest.fn(() => 'STATE'),
    formatEntityAttributeValue: jest.fn(() => '1°'),
    hassUrl: jest.fn(u => u),
  };
  const config = {
    id: 'geo_location.p', display: 'attribute', attribute: 'marker_label',
    prefix: '', suffix: '', label: null, size: 28, color: 'red',
    zIndexOffset: 0, tapAction: {}, css: '', pillCalloutMinZoom: 15,
    positionUpdateThreshold: 10, circleConfig: {}, geoJsonConfig: {},
    rotationAttribute: null, rotationTransition: 0,
  };
  const map = { distance: jest.fn(() => 0), getZoom: jest.fn(() => 10) };
  return { entity: new Entity(config, hass, map, noop, noop, noop, false), hass };
}

describe('marker_info (D4e)', () => {
  it('a marker with info: flagged for the element, and a popup with its text', () => {
    const { entity, hass } = makeEntity({ title: 'Longyearbyen', text: 'Now: 0.7 °C\n<b>6 h</b>' });
    const m = entity.createMapMarker();
    expect(m.options.icon.options.html).toContain('info="true"');
    const popup = m.getPopup();
    expect(popup).toBeTruthy();
    expect(popup.options.maxWidth).toBe(360);
    expect(popup.options.offset).toEqual([0, -14]);
    const content = popup._content;
    expect(typeof content).toBe('function');
    expect(content()).toBe('<div class="ltmc-shape-info"><b>Longyearbyen</b><br>Now: 0.7 °C<br>&lt;b&gt;6 h&lt;/b&gt;</div>');
    // the text is read when the popup opens: a newer forecast shows
    hass.states['geo_location.p'].attributes.marker_info = { title: 'Longyearbyen', text: 'Now: 1.0 °C' };
    expect(content()).toContain('Now: 1.0 °C');
    hass.states['geo_location.p'].attributes.marker_info = null;
    expect(content()).toBe('');
  });

  it('a marker without info: no flag, no popup; a malformed one counts as none', () => {
    for (const info of [undefined, 'text', { title: ' ' }]) {
      const m = makeEntity(info).entity.createMapMarker();
      expect(m.options.icon.options.html).toContain('info=""');
      expect(m.getPopup()).toBeUndefined();
    }
  });

  it('a photo or link (D4g, backlog 346) opens the popup too, and Details opens the entity dialog', () => {
    const photo = {
      url: 'https://upload.wikimedia.org/x/320px-a.jpg', page: 'https://commons.wikimedia.org/wiki/File:A.jpg',
      credit: 'Someone', licence: 'CC BY 4.0', source: 'Wikimedia Commons',
    };
    const { entity, hass } = makeEntity(undefined);
    const attrs = hass.states['geo_location.p'].attributes;
    attrs.marker_photo = photo;
    attrs.marker_links = [{ label: 'VesselFinder', url: 'https://www.vesselfinder.com/vessels/details/9606900' }];
    const m = entity.createMapMarker();
    expect(m.options.icon.options.html).toContain('info="true"');
    const content = m.getPopup()._content;
    expect(content()).toContain('<div class="ltmc-extras"><div class="ltmc-title">');
    expect(content()).not.toContain('ltmc-shape-info');
    attrs.name = 'VIKING GRACE';
    expect(content()).toContain('<div class="ltmc-title">VIKING GRACE</div>');

    // the button, wired when the popup opens, closes it and asks Home Assistant for the entity's dialog
    const box = document.createElement('div');
    box.innerHTML = content();
    const card = { dispatchEvent: jest.fn() };
    entity.map.getContainer = () => ({ getRootNode: () => ({ host: card }) });
    m.getElement = () => ({ querySelector: jest.fn() }); // a canvas marker's stand-in: it cannot dispatch
    m.closePopup = jest.fn();
    m.closeTooltip = jest.fn();
    m.fire('popupopen', { popup: { getElement: () => box } });
    expect(m.closeTooltip).toHaveBeenCalled(); // the hover box does not sit behind the popup
    box.querySelector('.ltmc-details-button').click();
    expect(m.closePopup).toHaveBeenCalled();
    const ev = card.dispatchEvent.mock.calls[0][0];
    expect(ev.type).toBe('hass-action');
    expect(ev.detail).toEqual({ config: { entity: 'geo_location.p', tap_action: { action: 'more-info' } }, action: 'tap' });

    expect(ev.bubbles && ev.composed).toBe(true);

    // info and a photo: the text first, then the photo
    attrs.marker_info = { title: 'T', text: 'x' };
    expect(content().indexOf('ltmc-shape-info')).toBeLessThan(content().indexOf('ltmc-extras'));
    expect(content()).not.toContain('ltmc-title'); // D4e's title heads it
  });

  it('a hover box Leaflet opens on the same click is closed a tick later, while the popup is open', () => {
    jest.useFakeTimers();
    try {
      const { entity, hass } = makeEntity(undefined);
      hass.states['geo_location.p'].attributes.marker_links = [{ label: 'V', url: 'https://v.example/1' }];
      const m = entity.createMapMarker();
      m.closeTooltip = jest.fn();
      m.isPopupOpen = () => true;
      m.fire('tooltipopen');
      expect(m.closeTooltip).not.toHaveBeenCalled();
      jest.runOnlyPendingTimers();
      expect(m.closeTooltip).toHaveBeenCalledTimes(1);
      m.isPopupOpen = () => false;
      m.fire('tooltipopen');
      jest.runOnlyPendingTimers();
      expect(m.closeTooltip).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a photo arriving after the marker was made binds the popup in place; it going drops it', () => {
    const { entity, hass } = makeEntity(undefined);
    const attrs = hass.states['geo_location.p'].attributes;
    entity.marker = entity.createMapMarker();
    expect(entity.marker.getPopup()).toBeUndefined();
    attrs.marker_links = [{ label: 'VesselFinder', url: 'https://www.vesselfinder.com/vessels/details/1' }];
    entity.refreshMarkerPopup();
    expect(entity.marker.getPopup()).toBeTruthy();
    expect(entity.marker.options.icon.options.html).toContain('info="true"');
    delete attrs.marker_links;
    entity.refreshMarkerPopup();
    expect(entity.marker.getPopup()).toBeFalsy();
    expect(entity.marker.options.icon.options.html).toContain('info=""');
  });

  it('the element lets a click with info through to Leaflet, and otherwise opens the entity dialog', () => {
    const tap = MapCardEntityMarker.prototype._badgeTap;
    const withInfo = { info: 'true', entityId: 'geo_location.p', tapAction: {}, dispatchEvent: jest.fn() };
    const ev1 = { stopPropagation: jest.fn() };
    tap.call(withInfo, ev1);
    expect(ev1.stopPropagation).not.toHaveBeenCalled();
    expect(withInfo.dispatchEvent).not.toHaveBeenCalled();
    const plain = { info: '', entityId: 'geo_location.p', tapAction: { action: 'more-info' }, dispatchEvent: jest.fn() };
    const ev2 = { stopPropagation: jest.fn() };
    tap.call(plain, ev2);
    expect(ev2.stopPropagation).toHaveBeenCalled();
    expect(plain.dispatchEvent).toHaveBeenCalledTimes(1);
    expect(plain.dispatchEvent.mock.calls[0][0].type).toBe('hass-action');
  });

  it('Details asks from the map itself when it is in no card', () => {
    const { entity } = makeEntity(undefined);
    const container = document.createElement('div');
    const heard = jest.fn();
    container.addEventListener('hass-action', heard);
    entity.map.getContainer = () => container;
    entity._openDialog();
    expect(heard.mock.calls[0][0].detail.config.entity).toBe('geo_location.p');
  });
});

describe("an aircraft's own box (D4l)", () => {
  const AIRCRAFT = { map_layer: 'air', identity: '781684', callsign: 'CES788', airline_short: 'China Eastern',
    aircraft_type: 'A359', aircraft_name: 'Airbus A350-900', registration: 'B-307Y' };
  const plane = (more = {}) => {
    const made = makeEntity(undefined);
    Object.assign(made.hass.states['geo_location.p'].attributes, AIRCRAFT, more);
    made.attrs = made.hass.states['geo_location.p'].attributes;
    return made;
  };

  it('a click opens it with no photo and no link, with Details in it', () => {
    const { entity } = plane();
    const m = entity.createMapMarker();
    expect(m.options.icon.options.html).toContain('info="true"');
    const html = m.getPopup()._content();
    expect(html).toContain('<div class="ltmc-title">China Eastern 788</div>');
    expect(html).toContain('B-307Y');
    expect(html).toContain('ltmc-details-button');
    expect(html).not.toContain('<img');
    expect(html.match(/ltmc-title/g)).toHaveLength(1); // named once, above the photo
  });

  it("not for another kind of marker, nor over the dashboard's own tap action", () => {
    for (const more of [{ map_layer: 'rail' }, { map_layer: 'air_warfare' }, { identity: 'MAPA-1' }]) {
      expect(plane(more).entity.createMapMarker().getPopup()).toBeUndefined();
    }
    const { entity } = plane();
    entity.config.tapAction = { action: 'none' };
    expect(entity.createMapMarker().getPopup()).toBeUndefined();
  });

  it('an open box follows its aircraft, and leaves the rest of the popup alone', () => {
    const { entity, attrs } = plane({ altitude_m: 10000 });
    const m = entity.marker = entity.createMapMarker();
    const el = document.createElement('div');
    el.innerHTML = m.getPopup()._content();
    m.getPopup().getElement = () => el;
    const button = el.querySelector('.ltmc-details-button');
    attrs.altitude_m = 9000;
    entity._refreshAircraftBox();
    expect(el.textContent).not.toContain('9,000 m'); // closed: nothing is written
    m.isPopupOpen = () => true;
    entity._refreshAircraftBox();
    expect(el.textContent).toContain('29,528 ft (9,000 m)');
    expect(el.querySelector('.ltmc-details-button')).toBe(button);
    expect(el.querySelectorAll('.ltmc-aircraft')).toHaveLength(1);
  });

  it('the popup is as tall as the map leaves room for', () => {
    const { entity } = plane();
    entity.map.getSize = () => ({ x: 800, y: 600 });
    const popup = entity.createMapMarker().getPopup();
    popup._content();
    expect(popup.options.maxHeight).toBe(510);
    entity.map.getSize = () => ({ x: 300, y: 200 });
    popup._content();
    expect(popup.options.maxHeight).toBe(160);
  });

  it('and no taller than the room below the overview panel where the window is too narrow for both', () => {
    const { entity } = plane();
    const rect = (x0, y0, x1, y1) => () => ({ left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 });
    const box = document.createElement('div'), panel = Object.assign(document.createElement('div'), { id: 'overview' });
    box.getBoundingClientRect = rect(0, 0, 620, 600);
    panel.getBoundingClientRect = rect(12, 12, 372, 212);
    document.body.append(box, panel);
    entity.map.getSize = () => ({ x: 620, y: 600 });
    entity.map.getContainer = () => box;
    const popup = entity.createMapMarker().getPopup();
    popup._content();
    expect(popup.options.maxHeight).toBe(600 - 212 - 90);
    box.remove();
    panel.remove();
  });

  it('asks for the photo when it opens without a hover first, and shows it when it arrives', async () => {
    const { entity, hass } = plane({ marker_photo_lookup: '/api/live_track_salt/photo/781684' });
    hass.callApi = jest.fn(async () => ({ photo: { url: 'https://t.example/a.jpg', page: 'https://p.example/a', credit: 'Ann' } }));
    const m = entity.marker = entity.createMapMarker();
    m.isPopupOpen = () => true;
    m.closeTooltip = jest.fn();
    m.getPopup().update = jest.fn();
    m.fire('popupopen', { popup: { getElement: () => document.createElement('div') } });
    await new Promise((r) => setTimeout(r, 0));
    expect(hass.callApi).toHaveBeenCalledWith('GET', 'live_track_salt/photo/781684');
    expect(m.getPopup().update).toHaveBeenCalledTimes(1);
    expect(m.getPopup()._content()).toContain('https://t.example/a.jpg');
  });
});
