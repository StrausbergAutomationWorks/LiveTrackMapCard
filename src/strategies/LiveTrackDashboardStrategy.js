/**
 * The Live Track dashboard (backlog 413): Settings > Dashboards > Add dashboard > Live Track. The dashboard was part
 * of the design from the start; until 2026-12-27 a user had to build it from README examples.
 *
 * Home Assistant stores only `strategy: {type: custom:live-track}` and asks this class for the views each time the
 * dashboard opens, so a card update improves every user's dashboard and nothing a user made is ever rewritten.
 *
 * Options, all optional: `map:` a mapping laid over the map card's config (x, y, zoom, theme_mode, tile_layers ...);
 * `filters: false` leaves out the second view.
 */
import { liveTrackMapConfig } from "../util/LiveTrackMap.js";

export const STRATEGY = "live-track";

export default class LiveTrackDashboardStrategy extends HTMLElement {
  static noEditor = true;

  /** Home Assistant 2026.7+. Nothing here depends on a registry: the map card follows the states by itself. */
  static registryDependencies = [];

  /**
   * Never. By default a strategy is run again on every entity registry change, and every ship that arrives is one:
   * the map would be rebuilt, and the view lost, many times an hour.
   * @returns {boolean}
   */
  static shouldRegenerate() {
    return false;
  }

  /** @returns {{title: string, icon: string}} what the create dialog starts with */
  static getCreateSuggestions() {
    return { title: "Live Track", icon: "mdi:radar" };
  }

  /**
   * @param {object} config the strategy as stored
   * @param {object} hass
   * @returns {Promise<object>} the dashboard
   */
  static async generate(config, hass) {
    const extra = config?.map && typeof config.map === "object" && !Array.isArray(config.map) ? config.map : {};
    const views = [{
      title: "Map",
      path: "map",
      icon: "mdi:map",
      type: "panel",
      // The People / Devices / Zones panel would cover half the map on a phone; people are still drawn. `map: {overview: true}` shows it.
      cards: [{ ...liveTrackMapConfig(hass), overview: false, ...extra, type: "custom:live-track-map-card" }],
    }];
    if (config?.filters !== false) {
      views.push({ title: "Show on the map", path: "filters", icon: "mdi:filter-variant", cards: [{ type: "custom:live-track-map-filter-card" }] });
    }
    return { title: "Live Track", views };
  }
}
