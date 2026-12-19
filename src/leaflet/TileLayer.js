import L from "leaflet";
import { concerns, drawPatched } from './CrimeaPatch.js';
import { redraw } from './Redraw';


export default class TileLayer extends L.TileLayer {

  /**
   * With the option `crimeaPatch` (MapCard sets it for OpenStreetMap's standard tiles), the few tiles that show
   * Crimea's northern border or its label are drawn on a canvas with both put right (CrimeaPatch.js). Every other
   * tile, and one that fails to load or may not be read back, is Leaflet's own image as before.
   * @param {object} coords the tile
   * @param {Function} done called with an error or null, and the tile
   * @returns {HTMLElement} the tile's element
   */
  createTile(coords, done) {
    if (!this.options.crimeaPatch || !concerns(coords)) return super.createTile(coords, done);
    const url = this.getTileUrl(coords);
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    canvas.setAttribute("role", "presentation");
    // Leaflet and Redraw.js read these two off a tile as they do off an image.
    canvas.src = url;
    canvas.complete = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    // As Leaflet does for its own images: Home Assistant's pages send no referrer, and OpenStreetMap refuses without.
    if (typeof this.options.referrerPolicy === "string") img.referrerPolicy = this.options.referrerPolicy;
    img.onload = () => {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      try {
        drawPatched(ctx, img, coords);
      } catch {
        ctx.drawImage(img, 0, 0, 256, 256);
      }
      canvas.complete = true;
      done(null, canvas);
    };
    img.onerror = (e) => {
      canvas.complete = true;
      done(e, canvas);
    };
    img.src = url;
    return canvas;
  }

  redraw() {
    redraw(this);
  }
}
