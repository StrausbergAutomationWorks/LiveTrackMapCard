import { jest, describe, beforeEach, it, expect } from '@jest/globals';

const mockRender = jest.fn();
const mockDispose = jest.fn();
jest.mock('../util/WarningBox.js', () => ({
  WarningBox: jest.fn().mockImplementation(() => ({ render: mockRender, dispose: mockDispose })),
}));
jest.mock('lit', () => ({
  LitElement: class LitElement {
    static get properties() { return {}; }
    static get styles() { return ''; }
    requestUpdate() {}
    connectedCallback() {}
    disconnectedCallback() {}
  },
  html: (strings) => strings.join(''),
  css: (strings) => strings.join('')
}));
jest.mock('../util/Logger.js');

import MapCard from './MapCard.js';
import { WarningBox } from '../util/WarningBox.js';

// The countdown box (06_MAP_CONTRACT.md D4j `warning_list`, 2026-12-03): the card builds it on the map, feeds it
// every render, and disposes of it on teardown; a failure never stops the map.
describe('MapCard and the warning box', () => {
  let card;
  beforeEach(() => {
    jest.clearAllMocks();
    WarningBox.mockImplementation(() => ({ render: mockRender, dispose: mockDispose }));
    card = new MapCard();
    card.map = { remove: jest.fn() };
  });

  it('builds it on the map', () => {
    card._setupWarningBox();
    expect(WarningBox).toHaveBeenCalledWith(card.map);
    expect(card.warningBox).toBeDefined();
  });

  it('a failure never stops the map', () => {
    WarningBox.mockImplementation(() => { throw new Error('boom'); });
    expect(() => card._setupWarningBox()).not.toThrow();
    expect(card.warningBox).toBeUndefined();
  });

  it('render feeds it the states', () => {
    card._setupWarningBox();
    const svc = () => ({ render: jest.fn() });
    Object.assign(card, {
      setupNeeded: false, hass: { states: {}, themes: {} }, themeMode: 'light',
      pluginsRenderService: svc(), tileLayersService: svc(), geoJsonRenderService: svc(), shapeLayersService: svc(),
      pointLayersService: svc(), radarOverlayService: svc(), initialViewRenderService: svc(),
      entitiesRenderService: svc(),
    });
    card._healSize = jest.fn();
    card._config = { title: '', mapHeight: 400 };
    card.render();
    expect(mockRender).toHaveBeenCalledWith(card.hass);
  });

  it('teardown disposes of it', () => {
    card._setupWarningBox();
    card._teardown();
    expect(mockDispose).toHaveBeenCalledTimes(1);
    expect(card.warningBox).toBeUndefined();
  });
});
