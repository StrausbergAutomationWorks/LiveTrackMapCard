import { parseWeatherArea } from "../util/WeatherArea.js";
import { parseCreditsCollapse } from "../util/CreditsToggle.js";
import L from 'leaflet';
import EntityConfig from "./EntityConfig.js";
import PluginConfig from "./PluginConfig.js";
import TileLayerConfig from "./TileLayerConfig.js";
import WmsLayerConfig from "./WmsLayerConfig.js";
import GeoJsonLayerConfig from "./GeoJsonLayerConfig.js";
import Logger from "../util/Logger.js";
import Entity from "../models/Entity.js";
import FocusFollowConfig from "./FocusFollowConfig.js";
import { parsePathOptions } from "../services/path/options.js";
import { parseEntityFilter } from "../util/EntityFilter.js";
import { withLiveTrackDefaults } from "../util/LiveTrackDefaults.js";


export default class MapConfig {
  /** @type {string} */
  title;
  focusEntity;
  /** @type {number} */
  x;
  /** @type {number} */
  y;
  /** @type {number} */
  zoom;
  /** @type {number} */
  cardSize;
  /** @type {[EntityConfig]} */
  entities;
  /** @type {[WmsLayerConfig]} */
  wms;
  /** @type {[GeoJsonLayerConfig]} */
  geojson;
  /** @type {[TileLayerConfig]} */
  tileLayers;
  /** @type {TileLayerConfig} */
  tileLayer;
  /** @type {[PluginConfig]} */
  plugins;
   /** @type {Date|Entity} */
  historyStart;
  /** @type {Date|Entity} */
  historyEnd;
  /** @type {boolean} */
  historyDateSelection;
  /** @type {string} */
  themeMode;
  /** @type {object} */
  mapOptions;
  /** @type {FocusFollowConfig} */
  focusFollow;
  /** @type {boolean} */
  clusterMarkers;
  /** @type {boolean} plain markers on a canvas (canvas_markers, default true) */
  canvasMarkers;

  /** @type {boolean} */
  debug = false;

  constructor(inputConfig) {
    this.title = inputConfig.title;
    this.focusEntity = inputConfig.focus_entity;
    this.focusFollow = new FocusFollowConfig(inputConfig.focus_follow, inputConfig.focus_follow_pause);
    this.x = inputConfig.x;
    this.y = inputConfig.y;
    this.zoom = this._setConfigWithDefault(inputConfig.zoom, 12);
    this.cardSize = this._setConfigWithDefault(inputConfig.card_size, 5);
    this.mapOptions = this._normalizeMapOptions(this._setConfigWithDefault(inputConfig.map_options, {}));

    // Get theme mode.
    this.themeMode = ['dark', 'light', 'auto'].includes(inputConfig.theme_mode) ? inputConfig.theme_mode : 'auto';

    // Enable marker clustering (default: false)
    this.clusterMarkers = this._setConfigWithDefault(inputConfig.cluster_markers, false);
    // Plain markers drawn on a canvas (map capacity, card SSOT 2026-10-25). On unless the
    // dashboard says `canvas_markers: false`; never with clustering (MapCard).
    this.canvasMarkers = inputConfig.canvas_markers !== false;

    // Path-following (item 270 part 2): water markers slide along the water
    // from zoom 14 up. ON by default (Lee, 2026-09-29); `path_following:
    // false` turns it off, `path_min_zoom` moves the gate,
    // `path_tile_sources` replaces the vector tile sources.
    this.pathFollowing = parsePathOptions(inputConfig);

    // Enable debug messaging.
    // Card is quite chatty with this enabled.
    if (inputConfig.debug){
      Logger.enableDebug();
    }

    // Default historyStart/historyEnd can be set at the top level.
    // Entities can override these dates on an individual basis.
    //
    // If historyDateSelection is true, this replaces top level date functionality (and any entities that don't provide their own dates will also use this)
    this.historyDateSelection = inputConfig.history_date_selection ? true : false;
    if (this.historyDateSelection) {
      this.historyStart = null;
      this.historyEnd = null;
    } else {
        // Pass as is.
        this.historyStart = inputConfig.history_start ?? null;
        this.historyEnd = inputConfig.history_end ?? "now";
    }

    // `entity_filter` (Lee, 2026-11-20): the card picks its own entities (util/EntityFilter.js).
    // Parsed here so a malformed filter is refused like any invalid config; MapCard runs it.
    this.entityFilter = parseEntityFilter(inputConfig.entity_filter);
    /** One EntityConfig per entry object, so an entry the filter keeps is not parsed again. */
    this._entityConfigOf = new WeakMap();
    // The dashboard's own `entities:`, one per entity; they come before the filter's and win.
    this.staticEntries = MapConfig.firstPerEntity(inputConfig["entities"] ? inputConfig.entities : []);
    this.entities = this.staticEntries.map((ent) => this.entityConfigFor(ent));


    // Allow as none array
    let wms = this._setConfigWithDefault(inputConfig.wms, []);
    this.wms = (this._setConfigWithDefault(Array.isArray(wms) ? wms : [wms], [])).map((wms) => {
      return new WmsLayerConfig(wms.url, wms.options, wms.history);
    });

    // GeoJSON layers from Home Assistant entity attributes
    let geojson = this._setConfigWithDefault(inputConfig.geojson, []);
    this.geojson = (this._setConfigWithDefault(Array.isArray(geojson) ? geojson : [geojson], [])).map((gj) => {
      return new GeoJsonLayerConfig(gj);
    });

    // Allow as none array
    let tile_layers = this._setConfigWithDefault(inputConfig.tile_layers, []);
    this.tileLayers = (this._setConfigWithDefault(Array.isArray(tile_layers) ? tile_layers : [tile_layers], [])).map((tile) => {
      const layer = new TileLayerConfig(tile.url, tile.options, tile.history);
      // A named overlay gets a checkbox in the card's layer control;
      // `show: false` starts it unticked (Lee, 2026-10-05: rail overlay on/off).
      layer.name = typeof tile.name === "string" && tile.name.trim() !== "" ? tile.name.trim() : null;
      layer.show = tile.show !== false;
      return layer;
    });

    // Shapes on the map (06_MAP_CONTRACT.md D12, backlog 277): absent or
    // `auto` finds publishers by attribute shape, `false` turns it off, a
    // list names them. Parsed by ShapeLayersRenderService.
    this.shapeLayers = inputConfig.shape_layers;
    this.shapeStyle = inputConfig.shape_style;
    // Points on the map (06_MAP_CONTRACT_OVERLAYS.md D19): absent or `auto` finds publishers by attribute
    // shape, `false` turns it off, a list names them. Parsed by PointLayersRenderService.
    this.pointLayers = inputConfig.point_layers;

    // The weather radar overlay (06_MAP_CONTRACT_OVERLAYS.md D13, backlog
    // 280): absent offers it, ticked; `false` removes it; a mapping sets
    // opacity, show, rainviewer_scheme, sources. Parsed by RadarOverlayService.
    this.weatherRadar = inputConfig.weather_radar;

    // The lightning overlay (06_MAP_CONTRACT_OVERLAYS.md D14): absent offers
    // it; `false` removes it; a mapping sets opacity, show, outline. Parsed by
    // LightningOverlayService.
    this.lightning = inputConfig.lightning;

    // The cloud overlay (06_MAP_CONTRACT_OVERLAYS.md D17): absent offers it,
    // unticked; `false` removes it; a mapping sets opacity, show. Parsed by
    // CloudOverlayService.
    this.clouds = inputConfig.clouds;

    // Santa on Christmas Eve: absent offers him, ticked, during the flight; `false` never does; a mapping sets show.
    // Parsed by SantaOverlayService.
    this.santa = inputConfig.santa;

    // `layer_control: false` (Lee, 2026-11-02): no checkboxes. Every overlay stays as configured here and a viewer's
    // stored choice is ignored, since nobody could change it back. TileLayersService.
    this.layerControl = inputConfig.layer_control !== false;
    // `layer_control_collapsed` (Lee, 2026-11-19): the checkboxes fold behind Leaflet's layers icon; `false` keeps
    // them always open, as before. TileLayersService.
    this.layerControlCollapsed = inputConfig.layer_control_collapsed !== false;
    // `attribution_collapse` (Lee, 2026-11-19): the credits box opens in full, then collapses behind an "i" button
    // after 5 s or the viewer's first touch; `false` keeps it always open. util/CreditsToggle.js.
    this.creditsCollapse = parseCreditsCollapse(inputConfig.attribution_collapse);
    // `presence_markers` (Lee, 2026-11-19): people, devices and zones as Home Assistant's own map draws them
    // (every non-passive zone, picture pins, shared zone bubbles); `false` keeps the older markers.
    // presence/PresenceRenderService.js.
    this.presenceMarkers = inputConfig.presence_markers !== false;
    // `overview` (Lee, 2026-11-19, step 2): the People / Devices / Zones panel beside the map. Unset: shown when
    // the card fills a panel view, as Home Assistant's own map card; true or false forces it. presence/LtmcMapOverview.js.
    this.overview = typeof inputConfig.overview === "boolean" ? inputConfig.overview : undefined;
    // `weather_area` (Lee, 2026-11-02): {latitude, longitude, radius_km}. Shapes are drawn only where they touch it,
    // radar tiles only inside its box. util/WeatherArea.js.
    this.weatherArea = parseWeatherArea(inputConfig.weather_area);

    // Allow as none array
    let plugins = this._setConfigWithDefault(inputConfig.plugins, []);
    this.plugins = (this._setConfigWithDefault(Array.isArray(plugins) ? plugins : [plugins], [])).map((plugin) => {
      return new PluginConfig(plugin.hacs, plugin.url, plugin.name, plugin.options);
    });

    const tileLayerUrl = this._setConfigWithDefault(inputConfig.tile_layer_url, "https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    this.tileLayer = tileLayerUrl
      ? new TileLayerConfig(
          tileLayerUrl,
          this._setConfigWithDefault(inputConfig.tile_layer_options, {}),
          null, // Default layer doesn't pass history by default.
          this._setConfigWithDefault(inputConfig.tile_layer_attribution, '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>')
        )
      : null;
    if(!(Number.isFinite(this.x) && Number.isFinite(this.y)) && this.focusEntity == null && this.entities.length == 0 && this.entityFilter == null) {
      throw new Error("We need a map latitude & longitude; set at least [x, y], a focus_entity or have at least 1 entities defined.");
    }
    Logger.debug(`[MapConfig]: created with title: ${this.title}, focusEntity: ${this.focusEntity}, x: ${this.x}, y: ${this.y}, zoom: ${this.zoom}, cardSize: ${this.cardSize}, entities: ${this.entities.map(e => e.id)}, wms: ${this.wms.map(l => l.url)}, tileLayers: ${this.tileLayers.map(l => l.url)}, plugins: ${this.plugins.map(p => p.name)}, historyStart: ${this.historyStart}, historyEnd: ${this.historyEnd}, historyDateSelection: ${this.historyDateSelection}, themeMode: ${this.themeMode}, mapOptions: ${this.mapOptions}, focusFollow: ${this.focusFollow}`);
  }

  /**
   * How this map's markers are drawn (MarkerPlacement): the canvas unless
   * `canvas_markers: false`, culling always; neither with clustering, where the
   * cluster group decides what is on the map.
   * @returns {{canvas: boolean, cull: boolean}}
   */
  get markerDrawing() {
    const cluster = Boolean(this.clusterMarkers);
    return { canvas: this.canvasMarkers && !cluster, cull: !cluster };
  }

  /**
   * The EntityConfig for one entry, built once per entry object (a string entry each time).
   * @param {object|string} ent
   * @returns {EntityConfig}
   */
  entityConfigFor(ent) {
    const keyed = ent !== null && typeof ent === "object";
    const cached = keyed ? this._entityConfigOf.get(ent) : undefined;
    if (cached) return cached;
    // Pass historyStart/ historyEnd defaults down to entity
    const config = new EntityConfig(ent, {
      historyStart: this.historyStart,
      historyEnd: this.historyEnd,
      // Is the date range manager enabled
      dateRangeManagerEnabled: (!!this.historyDateSelection)
    });
    if (keyed) this._entityConfigOf.set(ent, config);
    return config;
  }

  /**
   * Live Track entities listed in `entities:` by hand (or by auto-entities) get their default look too. Needs the
   * states, which a config does not have when it is parsed; runs once per config.
   * @param {object} states hass.states
   */
  applyLiveTrackDefaults(states) {
    if (this._defaultsApplied || !states) return;
    this._defaultsApplied = true;
    const next = this.staticEntries.map((ent) => withLiveTrackDefaults(ent, states));
    if (next.every((ent, i) => ent === this.staticEntries[i])) return;
    this.staticEntries = next;
    this.entities = next.map((ent) => this.entityConfigFor(ent));
  }

  /**
   * The entity list with the filter's entries after the dashboard's own (the first entry per
   * entity wins, so an entity listed in `entities:` keeps its own options).
   * @param {object[]} filtered entries from EntityFilter.entries()
   */
  setFilteredEntries(filtered) {
    this.entities = MapConfig.firstPerEntity([...this.staticEntries, ...filtered]).map((ent) => this.entityConfigFor(ent));
  }

  _setConfigWithDefault(input, d = null) {
    if (input === undefined || input === null) {
      if (d == null) {
        throw new Error("Missing key ");
      }
      return d;
    } else {
      return input;
    }
  }

  _normalizeMapOptions(mapOptions) {
    if (mapOptions?.crs === 'simple') {
      return {
        ...mapOptions,
        crs: L.CRS.Simple,
      };
    }

    return mapOptions;
  }

  /** @returns {boolean} if there is a title */
  get hasTitle() {
    return this.title != null;
  }

  /** @returns {number} the map height */
  get mapHeight() {
    if (this.hasTitle) {
      return (this.cardSize * 50) + 20 - 76 - 2;
    } else {
      return (this.cardSize * 50) + 20;
    }
  }

  /** @returns {[EntityConfig]} */
  get entitiesWithShowPath() {
    return this.entities.filter((ent) => ent.showPath);
  }

  /**
   * One entry per entity: the FIRST entry for an entity id wins, later ones
   * are dropped.
   *
   * auto-entities does not dedupe by default. An entity matching several
   * include branches - a specific branch, then a fallback, then a catch-all -
   * arrives once per branch, and each entry would become its own marker at
   * the same point: a permanent cluster, with the later entries' options
   * (a random colour, say) drawn alongside the right one. Branch order is how
   * a dashboard says which options apply, so the first entry is kept.
   * Entries without an entity id are passed through untouched.
   * @param {Array} entries entity entries as written
   * @returns {Array}
   */
  static firstPerEntity(entries) {
    const seen = new Set();
    return entries.filter((ent) => {
      const id = (typeof ent === "string" || ent instanceof String) ? String(ent) : ent?.entity;
      if (typeof id !== "string" || id === "") return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

}
