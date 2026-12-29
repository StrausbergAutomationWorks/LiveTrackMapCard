import { LitElement, html, css, unsafeCSS, svg } from "lit";
import { latenessColor, LATENESS_CSS } from "../util/Lateness.js";
import { HOLLOW_CASING, HOLLOW_LINE, LOST_BADGE_MIN, LOST_BADGE_SCALE, THREAT_CASING, THREAT_INK } from "../util/Threat.js";

/**
 * Picture markers only get a text overlay when the user asked for one.
 * Auto-generated initials (title) must not cover entity pictures (#197).
 * @param {string} prefix
 * @param {string} suffix
 * @param {string} label
 * @returns {boolean}
 */
export function shouldOverlayPictureLabel(prefix, suffix, label) {
  return Boolean(prefix || suffix || (label && String(label).trim()));
}

/**
 * A thin dark outline: four 1px offsets. text-shadow rather than
 * -webkit-text-stroke, which draws inside the glyph and thins it.
 */
export const LABEL_OUTLINE =
  "-1px -1px 0 rgba(0, 0, 0, 0.8), 1px -1px 0 rgba(0, 0, 0, 0.8), " +
  "-1px 1px 0 rgba(0, 0, 0, 0.8), 1px 1px 0 rgba(0, 0, 0, 0.8)";

/**
 * Text style for a label drawn on a filled marker: WHITE with a dark outline,
 * whatever the fill.
 *
 * The text colour is deliberately NOT chosen by contrast against the fill.
 * A label at marker sizes overflows the marker, so part of it sits on the
 * fill and part on the map tiles; a colour picked for the fill (black on
 * #F29F05, say) is lost where it crosses the map. White with an outline reads
 * on both. Only a marker with NO fill - a missing, empty or `transparent`
 * colour - keeps the theme's text colour, without an outline. Every other
 * colour string counts as a fill, whatever its syntax: a dashboard may set
 * `hsl(...)` or a name, and the first version of this rule (hex only) left
 * every marker filled by upstream's hashed `hsl()` colour without an outline.
 *
 * An explicit `labelColor` (the entity's `marker_label_color` or the
 * dashboard's `label_color`, backlog 238) replaces the white and KEEPS the
 * outline, on a fill or not: the outline is what carries the label where it
 * overflows onto the map.
 * @param {string} color the marker fill
 * @param {string} [labelColor] the label colour; empty or absent for the default
 * @param {string} [outlineColor] the outline colour; empty or absent for the default
 * @returns {string} an inline style fragment
 */
export function labelTextStyle(color, labelColor, outlineColor) {
  const outline = labelOutline(outlineColor);
  const l = typeof labelColor === "string" ? labelColor.trim() : "";
  if (l !== "") return `color: ${l}; text-shadow: ${outline};`;
  const c = typeof color === "string" ? color.trim().toLowerCase() : "";
  if (c === "" || c === "transparent") {
    return "color: inherit;";
  }
  return `color: #FFFFFF; text-shadow: ${outline};`;
}

/**
 * The label outline: LABEL_OUTLINE, or the same four 1px offsets in the
 * emitter's `marker_label_outline_color`. An outline matching the FILL makes
 * a label that overflows the disc read as if the disc went on under it.
 * @param {string} [outlineColor] empty or absent for the default
 * @returns {string} a text-shadow value
 */
export function labelOutline(outlineColor) {
  const o = typeof outlineColor === "string" ? outlineColor.trim() : "";
  if (o === "") return LABEL_OUTLINE;
  // "none": no outline at all (2026-10-10, D4a).
  if (o.toLowerCase() === "none") return "none";
  return `-1px -1px 0 ${o}, 1px -1px 0 ${o}, -1px 1px 0 ${o}, 1px 1px 0 ${o}`;
}

/**
 * Inline style turning a marker picture. Empty when there is no angle.
 *
 * The angle is used exactly as given - an accumulated value past 360 or below
 * 0 is what keeps a CSS transition turning the short way.
 * @param {string} rotation degrees, or empty for none
 * @param {string} transition seconds
 * @returns {string}
 */
export function pictureRotationStyle(rotation, transition) {
  if (rotation == null || String(rotation).trim() === "") return "";
  const deg = Number(rotation);
  if (!Number.isFinite(deg)) return "";
  const t = Number(transition);
  const secs = Number.isFinite(t) && t >= 0 ? t : 0;
  return `transform: rotate(${deg}deg); transition: transform ${secs}s linear;`;
}

/**
 * The altitude at which the ground shadow stops growing: 40,000 ft.
 */
export const SHADOW_FULL_M = 12192;

/**
 * Inline style casting a picture's GROUND SHADOW (06_MAP_CONTRACT.md
 * D4a-shadow; Lee 2026-10-21): an aircraft drawn as a picture reads as flying
 * when its shadow falls on the map beside it, further away the higher it is.
 *
 * It sits on the marker element, which never turns: a CSS filter on a parent
 * is applied after its child's rotation, so the shadow keeps one direction
 * (light from the upper left) whichever way the picture faces. A filter's
 * output is not clipped by the element's own `overflow: hidden`, so a round
 * picture marker does not cut it off. Separation grows with the square root
 * of altitude, and the shadow softens and fades as it moves away; offsets are
 * a fraction of the marker size, so a bigger marker casts a bigger shadow.
 * Values chosen by eye on OSM Standard tiles (Live Track Aircraft
 * 20_Research/icons_depth_20261021/), not measured.
 * @param {string} altitude metres, or empty for no shadow
 * @param {number} size marker size in px
 * @returns {string}
 */
export function groundShadowStyle(altitude, size) {
  if (altitude == null || String(altitude).trim() === "") return "";
  const a = Number(altitude);
  const s = Number(size);
  if (!Number.isFinite(a) || !Number.isFinite(s) || s <= 0) return "";
  const f = Math.sqrt(Math.min(Math.max(a, 0), SHADOW_FULL_M) / SHADOW_FULL_M);
  const off = +(s * (0.025 + 0.12 * f)).toFixed(1);
  const blur = +(0.6 + 0.35 * off).toFixed(1);
  const op = +(0.55 - 0.25 * f).toFixed(2);
  return `filter: drop-shadow(${off}px ${off}px ${blur}px rgba(0, 0, 0, ${op})); transition: filter 3s linear;`;
}

/**
 * Inline style turning the arrow's frame. Empty when there is no angle, and
 * then no arrow is drawn at all. The angle is used as given, accumulated
 * past 360 or below 0, so the CSS transition turns the short way.
 * @param {string} arrow degrees, or empty for none
 * @param {string} transition seconds
 * @returns {string}
 */
export function arrowStyle(arrow, transition) {
  return pictureRotationStyle(arrow, transition);
}

/**
 * The ring's width in CSS px from the element's `ring-width` attribute: a
 * positive finite number, fractions allowed, else 1 - the CSS border every
 * disc already has. The emitted range is enforced upstream (parseRingWidth);
 * this only refuses what cannot be a width.
 * @param {string} [ringWidth]
 * @returns {number}
 */
export function ringWidthPx(ringWidth) {
  if (ringWidth == null || String(ringWidth).trim() === "") return 1;
  const n = Number(ringWidth);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * The width the browser will actually DRAW for a border of `width` CSS px:
 * floored to whole device pixels, never under one. Measured in Chrome
 * 2026-09-20 at devicePixelRatio 1: 0.5, 1.25, 1.5 and 1.75 all compute to
 * 1px. The arrow is lifted by this, not by the asked-for width, or a 1.5
 * ring on a 1x screen would leave a half-pixel gap under the arrow.
 * @param {number} width CSS px
 * @param {number} [dpr] device pixels per CSS px; defaults to the window's, else 1
 * @returns {number} CSS px
 */
export function drawnBorderPx(width, dpr) {
  const r = Number.isFinite(dpr) && dpr > 0 ? dpr
    : (typeof window !== "undefined" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
  return Math.max(1, Math.floor(width * r + 1e-6)) / r;
}

/**
 * Inline style for the disc's ring (its CSS border). Without an emitted ring
 * colour it is the fill, as it always was, so the ring stays unseen; with
 * none of either the output is exactly the old `border-color: <fill>;`. The
 * border is inside the disc (box-sizing: border-box), so a wider ring takes
 * its pixels from the fill and the marker keeps its size.
 * @param {string} color the marker fill
 * @param {string} [ringColor] empty or absent for the fill
 * @param {string} [ringWidth] empty or absent for 1 px
 * @returns {string} an inline style fragment
 */
export function ringStyle(color, ringColor, ringWidth) {
  const r = typeof ringColor === "string" ? ringColor.trim() : "";
  const w = ringWidthPx(ringWidth);
  return `border-color: ${r !== "" ? r : (color ?? "")};` + (w !== 1 ? ` border-width: ${w}px;` : "");
}

/**
 * The pill's label width estimate, CSS px a character, and its padding each side (06_MAP_CONTRACT.md D4a-pill).
 * Estimated, not measured per label: the label's font is the disc's, the same on every marker; seen to fit five
 * characters at 28 px on the look page (2026-11-28).
 */
export const PILL_CHAR_PX = 8.4;
export const PILL_PAD_PX = 9;

/**
 * The pill's width for its label at height `h` (D4a-pill): wide enough for the text and its padding, never narrower
 * than tall.
 * @param {*} title the label
 * @param {number} h the marker's size, the pill's height
 * @returns {number}
 */
export function pillWidthPx(title, h) {
  const n = String(title ?? "").length;
  return Math.max(h, Math.round(n * PILL_CHAR_PX + 2 * PILL_PAD_PX));
}

/**
 * Distance from a pill's centre to its outer edge along a bearing (0 = north, clockwise), for a stadium `w` wide and
 * `h` tall: on a flat side, or on an end's half circle. A circle (w = h) gives h / 2 at every bearing.
 * @param {*} deg degrees, any number (accumulated angles allowed); not a number: north
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function pillEdgePx(deg, w, h) {
  const a = w / 2, b = h / 2, c = Math.max(0, a - b), t = ((Number(deg) || 0) * Math.PI) / 180;
  const ux = Math.abs(Math.sin(t)), uy = Math.abs(Math.cos(t));
  if (uy > 1e-9 && (b / uy) * ux <= c + 1e-9) return b / uy;
  return ux * c + Math.sqrt(Math.max(0, ux * ux * c * c - c * c + b * b));
}

/**
 * The shift that centres a pill wider than tall on Leaflet's icon box, which is `size` square and anchored at its
 * centre (Entity's DivIcon): the marker starts at the box's left edge, so without it a pill is drawn (w - size) / 2
 * east of its position.
 * @param {number} w the pill's width
 * @param {number} size
 * @returns {string} a CSS declaration, or "" when the pill is no wider than the box
 */
export function pillLeftStyle(w, size) {
  return w > size ? ` left: ${+((size - w) / 2).toFixed(2)}px;` : "";
}

/**
 * The stall pulse round a pill grows by the same pixels on every side, as round a disc: its box (the pill and `out`
 * px all round) is scaled 1.8 tall (1.4 held still, reduced motion, LATENESS_CSS), so the horizontal scale is
 * 1 + (s - 1) x height / width. Seen 2026-11-28: a plain scale(1.4) of a 70 x 38 box ran into the delay badge.
 * @param {number} w the pill's width
 * @param {number} size
 * @param {number} out how far outside the pill the pulse's box starts, px
 * @returns {string} CSS custom properties, or "" when the pill is no wider than tall
 */
export function pillPulseStyle(w, size, out) {
  if (!(w > size)) return "";
  const k = (size + 2 * out) / (w + 2 * out);
  return ` --ltmc-pulse-sx: ${+(1 + 0.8 * k).toFixed(3)}; --ltmc-pulse-sx-rm: ${+(1 + 0.4 * k).toFixed(3)};`;
}

/** The square's padding each side of its label, CSS px, and its corner radius as a fraction of its height (D4a-square). */
export const SQUARE_PAD_PX = 5;
export const SQUARE_RADIUS = 0.22;

/**
 * The square's width for its label at height `h` (06_MAP_CONTRACT.md D4a-square): square for one or two characters,
 * wider for a longer one.
 * @param {*} title the label
 * @param {number} h the marker's size
 * @returns {number}
 */
export function squareWidthPx(title, h) {
  const n = String(title ?? "").length;
  return Math.max(h, Math.round(n * PILL_CHAR_PX + 2 * SQUARE_PAD_PX));
}

/**
 * How far from the square's centre its arrow's base stands along a bearing (0 = north, clockwise): on the rounded
 * box's tangent across that bearing, so the base touches the box and never cuts a corner.
 * @param {*} deg degrees, any number; not a number: north
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function squareEdgePx(deg, w, h) {
  const t = ((Number(deg) || 0) * Math.PI) / 180, r = h * SQUARE_RADIUS;
  return (w / 2 - r) * Math.abs(Math.sin(t)) + (h / 2 - r) * Math.abs(Math.cos(t)) + r;
}

/** The bus's front end, kept clear of its label, and its padding each side, CSS px at 28 px tall (D4a-bus). */
export const BUS_FRONT_PX = 11;
export const BUS_PAD_PX = 7;
/** How far the wheels reach below the body, as a fraction of the size. */
export const BUS_WHEEL_DROP = 5.3 / 28;
/** The windscreen, on any fill. */
export const BUS_GLASS = "#CFE6F5";

/**
 * The bus's width for its label at body height `h` (06_MAP_CONTRACT.md D4a-bus): the text (the pill's estimate), its
 * padding and the windscreen, never under twice as wide as tall.
 * @param {*} title the label
 * @param {number} h the marker's size, the body's height
 * @returns {number}
 */
export function busWidthPx(title, h) {
  const n = String(title ?? "").length;
  return Math.max(2 * h, Math.round(n * PILL_CHAR_PX + 2 * BUS_PAD_PX + (BUS_FRONT_PX * h) / 28));
}

/**
 * Whether the bus faces west: its bearing has a westward part. It is seen from the side and stays upright, so it only
 * ever turns left or right; without a bearing, or due north or south, it faces east.
 * @param {*} deg degrees, any number (accumulated angles allowed)
 * @returns {boolean}
 */
export function busFacesWest(deg) {
  if (deg == null || String(deg).trim() === "") return false;
  return Math.sin(((Number(deg) || 0) * Math.PI) / 180) < -1e-6;
}

/**
 * How far from the bus's centre its arrow's base stands along a bearing (0 = north, clockwise): the nearest place where
 * the whole base is outside the box round the body, and on the southern half round the wheels too.
 * @param {*} deg degrees, any number; not a number: north
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function busEdgePx(deg, w, h) {
  const t = ((Number(deg) || 0) * Math.PI) / 180;
  const ux = Math.abs(Math.sin(t)), uy = Math.abs(Math.cos(t));
  const b = h / 2 + (Math.cos(t) < 0 ? h * BUS_WHEEL_DROP : 0);
  const half = arrowSize(h).w / 2;
  return Math.min(ux > 1e-9 ? (w / 2 + half * uy) / ux : Infinity, uy > 1e-9 ? (b + half * ux) / uy : Infinity);
}

/**
 * The bus's body and windscreen as SVG paths in CSS px, facing east, the body `w` by `h` with its outline `line` px
 * wide wholly inside that box.
 * @param {number} w
 * @param {number} h
 * @param {number} line
 * @returns {{body: string, glass: string, wheels: number[], wheelY: number, wheelR: number}}
 */
export function busParts(w, h, line) {
  const k = h / 28, i = line / 2, x0 = i, x1 = w - i, y0 = i, y1 = h - i;
  const p = (...v) => v.map((n) => +n.toFixed(2)).join(" ");
  return {
    body: `M${p(x0 + 3.5 * k, y0)} L${p(x1 - 8.5 * k, y0)} Q${p(x1 - 2.5 * k, y0, x1 - 1.5 * k, y0 + 6.5 * k)}`
      + ` L${p(x1, y0 + 14 * k)} L${p(x1, y1 - 3 * k)} Q${p(x1, y1, x1 - 3 * k, y1)} L${p(x0 + 3 * k, y1)}`
      + ` Q${p(x0, y1, x0, y1 - 3 * k)} L${p(x0, y0 + 3.5 * k)} Q${p(x0, y0, x0 + 3.5 * k, y0)} Z`,
    glass: `M${p(w - 12.5 * k, 4.5 * k)} L${p(w - 9.5 * k, 4.5 * k)} Q${p(w - 6.8 * k, 4.5 * k, w - 5.9 * k, 8.5 * k)}`
      + ` L${p(w - 4.6 * k, 15 * k)} L${p(w - 12.5 * k, 15 * k)} Z`,
    wheels: [+(12 * k).toFixed(2), +(w - 12 * k).toFixed(2)],
    wheelY: +(h + 0.5 * k).toFixed(2),
    wheelR: +(4.3 * k).toFixed(2),
  };
}

/**
 * The arrow's drawn size in CSS px for a marker of `size`: width 0.45 x size,
 * never under 8, and three quarters of that tall. One rule for the arrow and
 * for the delay badge, which must clear it.
 * @param {number} [size]
 * @returns {{w: number, h: number}}
 */
export function arrowSize(size) {
  const w = Math.max(8, Math.round((size || 24) * 0.45));
  return { w, h: Math.round(w * 0.75) };
}

/**
 * The narrowest the delay badge's label box may be, in CSS px: the disc, and
 * where an arrow is drawn, the arrow's reach beyond the ring on BOTH sides,
 * since the box is centred. The badge starts at the box's right edge, so it
 * clears the fill and an arrow pointing east (NICTD 515, 2026-10-04).
 * @param {number} size the disc
 * @param {boolean} hasArrow whether an arrow is drawn
 * @param {string} [ringWidth] the ring-width attribute
 * @param {number} [width] the marker's width where it is wider than `size` (a pill, D4a-pill); else the disc's
 * @returns {number}
 */
export function badgeMinWidth(size, hasArrow, ringWidth, width) {
  const disc = Number.isFinite(width) && width > 0 ? width : Number.isFinite(size) && size > 0 ? size : 0;
  if (!hasArrow) return disc;
  return disc + 2 * (arrowSize(size).h + drawnBorderPx(ringWidthPx(ringWidth)));
}

/**
 * The star (06_MAP_CONTRACT.md D4a `marker_shape`; Lee 2026-10-09 16:43:
 * "use the fuller star"). Inner points at half the outer radius.
 */
export const STAR_INNER = 0.5;
/** The inside star's scale: half the star's AREA (Lee: the border "take up 1/2 the star"). */
export const STAR_CORE = Math.SQRT1_2;
/**
 * How far above the star's centre its label sits, as a fraction of the
 * marker's size. 0: across the centre (Lee 2026-10-10 00:46: "drop the
 * numbers a bit so they run across the center"). It was 0.07 from
 * `629e52c`: a horizontal box fits a five-pointed star best a little above
 * the centre, and a 4-digit label then fitted a 50 px star (57 px centred).
 */
export const STAR_LABEL_LIFT = 0;

/**
 * A star's 1- and 2-character labels, larger (Lee 2026-10-10 00:46:
 * "Increase the size of the 1 number and 2 number numbers"): the font scale
 * by the label's length, 1 for any other length. The delay badge keeps its
 * own size.
 */
export const STAR_SHORT_LABEL_SCALE = Object.freeze({ 1: 1.5, 2: 1.3 });

/**
 * @param {unknown} label
 * @returns {number} the font scale for a star's label
 */
export function starLabelScale(label) {
  const n = label == null ? 0 : String(label).trim().length;
  return STAR_SHORT_LABEL_SCALE[n] || 1;
}

/** The star's thin white outline (Lee 16:43), drawn outside its edge. */
export const STAR_EDGE_COLOR = "#FFFFFF";

/**
 * A five-pointed star centred on 0,0, one point straight up, as an SVG
 * polygon `points` string.
 * @param {number} r outer radius
 * @param {number} [k] inner radius as a fraction of r
 * @returns {string}
 */
export function starPoints(r, k = STAR_INNER) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * k;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(rr * Math.cos(a)).toFixed(2)},${(rr * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
}

/**
 * The star INSIDE a disc (06_MAP_CONTRACT.md D4a `marker_symbol: "star"`;
 * Lee 2026-10-11 05:23, "fuller, small margin"): the fuller star
 * (STAR_INNER), its points at DISC_STAR_SIZE of the inner disc's radius
 * (the disc inside the ring), dropped by DISC_STAR_DROP of its own radius
 * so it sits centred to the eye (a five-pointed star's points reach higher
 * above its centre than below). Drawn in a 200-unit box over the disc's
 * padding box, so the ring's width never moves it.
 */
export const DISC_STAR_SIZE = 0.88;
export const DISC_STAR_DROP = 0.06;
/** The disc star's fill when the emitter sends no `marker_symbol_color`. */
export const DISC_STAR_COLOR = "#FFFFFF";

/**
 * The look properties a `marker_alternate` may replace (EntityConfig
 * parseMarkerAlternate's output); nothing else is swapped.
 */
export const ALTERNATE_PROPS = Object.freeze(["title", "color", "labelColor", "labelOutline", "arrowColor",
  "arrowOutline", "ringColor", "ringWidth", "shape", "symbol", "labelPlacement", "symbolColor", "symbolOutline"]);

/**
 * The width of the star's white outline stroke: half of it is under the
 * fill (paint-order stroke), so it shows about 1 px at size 24 and 2 px at 48.
 * @param {number} size the marker's size, CSS px
 * @returns {number}
 */
export function starEdgeWidth(size) {
  return Math.max(2, size / 12);
}

/**
 * The star's label outline: HEAVIER than the disc's (Lee 16:43: "Increase
 * the white outline of numbers"), eight directions at 1.5 px instead of four
 * at 1, so a number that crosses the star's coloured edge stays readable.
 * @param {string} [outlineColor] empty or absent for the default dark
 * @returns {string} a text-shadow value
 */
export function starLabelOutline(outlineColor) {
  const o = typeof outlineColor === "string" ? outlineColor.trim() : "";
  // "none": no outline at all (Lee 2026-10-10 00:46, D4a).
  if (o.toLowerCase() === "none") return "none";
  const c = o !== "" ? o : "rgba(0, 0, 0, 0.8)";
  const d = 1.5;
  return [[-d, -d], [0, -d], [d, -d], [-d, 0], [d, 0], [-d, d], [0, d], [d, d]]
    .map(([x, y]) => `${x}px ${y}px 0 ${c}`).join(", ");
}

/**
 * The star's label style: the emitter's label colour, else dark (the star's
 * inside is the FILL, which a star emitter sets light), with starLabelOutline.
 * @param {string} [labelColor]
 * @param {string} [outlineColor]
 * @returns {string}
 */
export function starLabelStyle(labelColor, outlineColor) {
  const l = typeof labelColor === "string" ? labelColor.trim() : "";
  return `color: ${l !== "" ? l : "#212121"}; text-shadow: ${starLabelOutline(outlineColor)};`;
}

/**
 * The shamrock (06_MAP_CONTRACT.md D4a `marker_shape: "shamrock"`; Lee 2026-11-09 00:53, Irish Rail's InterCity
 * trains: "a shamrock filled with #009444 and outlined and labeled with #fbaf41"): three heart-shaped leaves round the
 * centre, one straight up, and a stem between the lower two, in a 200-unit box (-100..100). Each leaf is two lobes
 * (circles) and a wedge from the centre; its outer notch is the lobes' gap.
 */
export const SHAMROCK_LEAF_ANGLES = Object.freeze([-90, 150, 30]);
export const SHAMROCK_LOBE = Object.freeze({ along: 50, across: 22, r: 28 });
export const SHAMROCK_STEM = "M 0 10 Q 6 55 22 88";
export const SHAMROCK_STEM_WIDTH = 12;

/**
 * The shamrock's parts in its 200-unit box: [{circle: [cx, cy, r]} | {polygon: "x,y ..."}], leaf by leaf.
 * @returns {Array<{circle?: number[], polygon?: string}>}
 */
export function shamrockParts() {
  const out = [];
  const { along, across, r } = SHAMROCK_LOBE;
  for (const deg of SHAMROCK_LEAF_ANGLES) {
    const a = (deg * Math.PI) / 180;
    const u = [Math.cos(a), Math.sin(a)];
    const v = [-Math.sin(a), Math.cos(a)];
    const at = (p, q) => [+(p * u[0] + q * v[0]).toFixed(2), +(p * u[1] + q * v[1]).toFixed(2)];
    for (const s of [1, -1]) out.push({ circle: [...at(along, s * across), r] });
    out.push({ polygon: [at(-4, 0), at(along - 10, 48), at(along - 10, -48)].map((p) => p.join(",")).join(" ") });
  }
  return out;
}

/**
 * The shamrock's outline in CSS px: the emitter's `marker_ring_width` when sent, else a sixteenth of the size, at
 * least 1.5 px (about 2.9 px on the live 46 px Intercity marker).
 * @param {number} size
 * @param {string} [ringWidth]
 * @returns {number}
 */
export function shamrockEdgePx(size, ringWidth) {
  const w = Number(ringWidth);
  if (ringWidth != null && String(ringWidth).trim() !== "" && Number.isFinite(w) && w > 0) return w;
  return Math.max(1.5, (size || 24) / 16);
}

/**
 * The disc's inner ring (06_MAP_CONTRACT.md D4a `marker_inner_ring_color`, `marker_inner_ring_width`; Lee 2026-11-09,
 * the Enterprise's "thin red inner ring"): an inset ring just inside the ring, taken from the fill. "" with no colour.
 * @param {string} [color]
 * @param {string} [width] absent: 1 px
 * @returns {string} an inline style fragment
 */
export function innerRingStyle(color, width) {
  const c = typeof color === "string" ? color.trim() : "";
  if (c === "") return "";
  const w = ringWidthPx(width);
  return ` box-shadow: inset 0 0 0 ${w}px ${c};`;
}

/**
 * The maple leaf (06_MAP_CONTRACT.md D4a `marker_shape: "maple"`; Lee
 * 2026-10-11 00:02, VIA Rail): the eleven-point leaf of the Flag of Canada,
 * in its own units. MAPLE_LEAF_VIEWBOX is its bounding box, measured with
 * getBBox in Chrome (bin\ltir_via_look\leafbox.html): x -1860..1860,
 * y -2000..2030.
 */
export const MAPLE_LEAF_PATH = "m-90 2030 45-863a95 95 0 0 0-111-98l-859 151 116-320a65 65 0 0 0-20-73l-941-762 212-99a65 65 0 0 0 34-79l-186-572 542 115a65 65 0 0 0 73-38l105-247 423 454a65 65 0 0 0 111-57l-204-1052 327 189a65 65 0 0 0 91-27l332-652 332 652a65 65 0 0 0 91 27l327-189-204 1052a65 65 0 0 0 111 57l423-454 105 247a65 65 0 0 0 73 38l542-115-186 572a65 65 0 0 0 34 79l212 99-941 762a65 65 0 0 0-20 73l116 320-859-151a95 95 0 0 0-111 98l45 863z";
export const MAPLE_LEAF_VIEWBOX = "-1860 -2000 3720 4030";
const MAPLE_LEAF_ASPECT = 3720 / 4030;
/** The outer band's width as a fraction of the marker (Lee: "wide enough to show on the map"). */
export const MAPLE_BAND = 0.12;
/** The leaf's height as a fraction of the marker (Lee: it "takes up most of the circle"). */
export const MAPLE_LEAF_SIZE = 0.58;
/** The disc's outline, inside the band (Lee: "The circle is outlined in #000000"). */
export const MAPLE_EDGE_COLOR = "#000000";
/** The leaf's colours when the emitter sends none (Lee: "#FF0000 outlined in #000000"). */
export const MAPLE_LEAF_COLOR = "#FF0000";
export const MAPLE_LEAF_OUTLINE = "#000000";

/**
 * The band's width in CSS px for a marker of `size`: MAPLE_BAND of it, never
 * under 3 so it still shows on a small marker.
 * @param {number} size
 * @returns {number}
 */
export function mapleBandPx(size) {
  return Math.max(3, (size || 24) * MAPLE_BAND);
}

/** The heading tag's font size as a fraction of the marker. */
export const TAG_FONT = 0.32;
/** Clear space between the marker's edge and the tag, CSS px. */
export const TAG_GAP = 2;
/** Where the tag goes when there is no heading: east, and the delay west. */
export const TAG_DEFAULT_ANGLE = 90;

/**
 * Where the label goes as a heading TAG (06_MAP_CONTRACT.md D4a
 * `marker_label_placement: "heading"`; Lee 2026-10-11 00:18: "make the
 * heading arrow the train number and keep the number horizontal"): its
 * centre's offset from the marker's centre, CSS px, along `angle` (0 north,
 * clockwise), far enough that the tag's box just clears the marker's edge
 * whichever side it is on, and the tag's size. Without a finite angle,
 * TAG_DEFAULT_ANGLE. The width is an estimate from the text's length
 * (0.62 em a character, bold digits); the tag is drawn centred on the point,
 * so an estimate off by a little moves only the gap.
 * @param {*} angle degrees, any number (accumulated angles allowed)
 * @param {number} size the marker, CSS px
 * @param {*} text the label
 * @param {boolean} [bare] no tag box: plain text (the delay)
 * @returns {{x: number, y: number, w: number, h: number, font: number, pad: number}}
 */
export function headingTag(angle, size, text, bare = false) {
  const s = Number.isFinite(size) && size > 0 ? size : 24;
  const n = text == null ? 0 : String(text).trim().length;
  const font = Math.max(10, Math.round(s * TAG_FONT));
  const pad = bare ? 0 : Math.round(font * 0.35);
  const h = bare ? font : font + Math.round(font * 0.35);
  const w = Math.round(font * 0.62 * n) + 2 * pad;
  const a = angle == null || String(angle).trim() === "" || !Number.isFinite(Number(angle))
    ? TAG_DEFAULT_ANGLE : Number(angle);
  const t = (a * Math.PI) / 180;
  const dx = Math.sin(t), dy = -Math.cos(t);
  const d = s / 2 + TAG_GAP + (Math.abs(dx) * w) / 2 + (Math.abs(dy) * h) / 2;
  return { x: +(dx * d).toFixed(2), y: +(dy * d).toFixed(2), w, h, font, pad };
}

/**
 * The tag's number colour when the emitter sends none: black or white,
 * whichever has the higher WCAG contrast against the tag's fill. Unlike a
 * label inside a disc (labelTextStyle), the tag's text sits wholly on its
 * own fill, so contrast with that fill is the right rule. Seen on the look
 * page 2026-10-11: white numbers on VIA's yellow (#FFCC00) tags barely
 * read; by this formula white is 1.5:1 there and black 13.9:1. A fill that
 * is not `#RRGGBB` keeps white.
 * @param {string} fill
 * @returns {string} "#000000" or "#FFFFFF"
 */
export function tagInk(fill) {
  const m = typeof fill === "string" ? /^#([0-9a-fA-F]{6})$/.exec(fill.trim()) : null;
  if (!m) return "#FFFFFF";
  const lin = (i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  const onWhite = 1.05 / (L + 0.05), onBlack = (L + 0.05) / 0.05;
  return onBlack > onWhite ? "#000000" : "#FFFFFF";
}

export default class MapCardEntityMarker extends LitElement {
  static get properties() {
    return {
      'entityId': {type: String, attribute: 'entity-id'},
      'title': {type: String, attribute: 'title'},
      'label': {type: String, attribute: 'label'},
      'prefix': {type: String, attribute: 'prefix'},
      'suffix': {type: String, attribute: 'suffix'},
      'tooltip': {type: String, attribute: 'tooltip'},
      'picture': {type: String, attribute: 'picture'},
      'barePicture': {type: String, attribute: 'bare-picture'},
      'groundShadow': {type: String, attribute: 'ground-shadow'},
      'rotation': {type: String, attribute: 'rotation'},
      'rotationTransition': {type: String, attribute: 'rotation-transition'},
      'icon': {type: String, attribute: 'icon'},
      'color': {type: String, attribute: 'color'},
      'labelColor': {type: String, attribute: 'label-color'},
      'arrow': {type: String, attribute: 'arrow'},
      'labelOutline': {type: String, attribute: 'label-outline'},
      'arrowColor': {type: String, attribute: 'arrow-color'},
      'arrowOutline': {type: String, attribute: 'arrow-outline'},
      'ringColor': {type: String, attribute: 'ring-color'},
      'ringWidth': {type: String, attribute: 'ring-width'},
      'innerRingColor': {type: String, attribute: 'inner-ring-color'},
      'innerRingWidth': {type: String, attribute: 'inner-ring-width'},
      'shape': {type: String, attribute: 'shape'},
      'symbol': {type: String, attribute: 'symbol'},
      'alternate': {type: String, attribute: 'alternate'},
      'labelPlacement': {type: String, attribute: 'label-placement'},
      'symbolColor': {type: String, attribute: 'symbol-color'},
      'symbolOutline': {type: String, attribute: 'symbol-outline'},
      'delayBadge': {type: String, attribute: 'delay-badge'},
      'delayLevel': {type: String, attribute: 'delay-level'},
      'pulse': {type: String, attribute: 'pulse'},
      'size': {type: Number},
      'tapAction': {type: Object, attribute: 'tap-action'},
      'info': {type: String, attribute: 'info'},
      'markerState': {type: String, attribute: 'state'},
      'noCourse': {type: String, attribute: 'no-course'},
      'pictureArrow': {type: String, attribute: 'picture-arrow'},
      'extraCssClasses': {type: String, attribute: 'extra-css-classes'},
    };
  }

  /**
   * One look, or two that take turns (D4a `marker_alternate`; Lee 2026-10-11
   * 16:11, the Maple Leaf). With an alternate, both looks are drawn stacked
   * and CSS fades between them (`ltmc-alt-a`/`-b`, each shown for `s`
   * seconds, a crossfade of an eighth of the cycle); nothing ticks in
   * JavaScript, so a slide in flight is not disturbed. Under
   * prefers-reduced-motion only the primary look is shown.
   * @returns {unknown}
   */
  render() {
    const alt = this._alternateLook();
    if (!alt) {
      const over = this._threatOverlay();
      return over === "" ? this._renderLook() : html`${this._renderLook()}${over}`;
    }
    const a = this._renderLook();
    const b = this._withLook(alt.look, () => this._renderLook());
    const cycle = 2 * alt.s;
    return html`
      <div class="alt-wrap" style="height: ${this.size}px; width: ${this.size}px;">
        <div class="alt-layer alt-a" style="animation-duration: ${cycle}s;">${a}</div>
        <div class="alt-layer alt-b" style="animation-duration: ${cycle}s;">${b}</div>
      </div>`;
  }

  /**
   * The `alternate` attribute decoded: the second look's property values and
   * the seconds each look is shown, or null (absent, empty, malformed).
   * @returns {{look: {[prop: string]: string}, s: number}|null}
   */
  _alternateLook() {
    if (typeof this.alternate !== "string" || this.alternate === "") return null;
    try {
      // A non-object throws (null) or has none of the look properties.
      const { s, ...look } = JSON.parse(decodeURIComponent(this.alternate));
      if (!ALTERNATE_PROPS.some((p) => p in look)) return null;
      const secs = Number.isFinite(s) && s > 0 ? s : 4;
      return { look, s: secs };
    } catch {
      return null;
    }
  }

  /**
   * Run `fn` with this element's look properties replaced by `look`, then
   * put them back. Only the look properties (ALTERNATE_PROPS) are touched.
   * @param {{[prop: string]: string}} look
   * @param {() => unknown} fn
   * @returns {unknown}
   */
  _withLook(look, fn) {
    const saved = {};
    for (const p of ALTERNATE_PROPS) {
      if (p in look) {
        saved[p] = this[p];
        this[p] = look[p];
      }
    }
    try {
      return fn();
    } finally {
      Object.assign(this, saved);
    }
  }

  _renderLook() {
    // The label as a heading tag (D4a `marker_label_placement: "heading"`):
    // the tag replaces the arrow and the label inside, and the delay moves to
    // the side opposite. Not on a picture or an icon, which draw their own.
    const tag = this._tagMode();
    if (this.shape === "star" && !this.picture && !this.icon) {
      // The star: no disc, no CSS ring. Arrow, pulse and delay badge as on
      // the disc, around the same box.
      return html`
        <div
          class="marker star ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="${starLabelStyle(this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${this.size}px;${STAR_LABEL_LIFT > 0 ? ` padding-bottom: ${+(2 * STAR_LABEL_LIFT * this.size).toFixed(2)}px;` : ""}"
          @click=${this._badgeTap}
          >
          ${this._pulse()}
          ${this._star()}
          ${tag ? this._tag() : this._arrow()}
          ${tag ? this._delayOpposite() : this._inner()}
        </div>
      `;
    }
    if (this.shape === "shamrock" && !this.picture && !this.icon) {
      // The shamrock: no disc, no CSS ring. Arrow, pulse and delay badge as on the disc, around the same box.
      return html`
        <div
          class="marker shamrock ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="${starLabelStyle(this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${this.size}px;"
          @click=${this._badgeTap}
          >
          ${this._pulse()}
          ${this._shamrock()}
          ${tag ? this._tag() : this._arrow()}
          ${tag ? this._delayOpposite() : this._inner()}
        </div>
      `;
    }
    if (this.shape === "maple" && !this.picture && !this.icon) {
      // The maple leaf: a disc in the fill with a wide band round it, both
      // drawn in SVG, no CSS ring.
      return html`
        <div
          class="marker maple ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="${starLabelStyle(this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${this.size}px;"
          @click=${this._badgeTap}
          >
          ${this._pulse()}
          ${this._maple()}
          ${tag ? this._tag() : this._arrow()}
          ${tag ? this._delayOpposite() : this._inner()}
        </div>
      `;
    }
    if (this.shape === "pill" && !this.picture && !this.icon) {
      // The pill (D4a-pill, 2026-11-28): the disc's fill, ring and inner ring on a stadium `size` tall and as
      // wide as its label, centred on the icon box; the arrow on the stadium's edge. With its label as a heading
      // tag there is nothing inside it, so it stays `size` wide and the tag and delay sit as on the disc.
      const pw = tag ? this.size : pillWidthPx(this.title, this.size);
      return html`
        <div
          class="marker pill ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="background-color: ${this.color}; ${ringStyle(this.color, this.ringColor, this.ringWidth)}${innerRingStyle(this.innerRingColor, this.innerRingWidth)} ${labelTextStyle(this.color, this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${pw}px;${pillLeftStyle(pw, this.size)}"
          @click=${this._badgeTap}
          >
          ${this._pulse(pw)}
          ${tag ? this._tag() : this._edgeArrow(pw, pillEdgePx(this.arrow, pw, this.size))}
          ${tag ? this._delayOpposite() : this._inner(pw)}
        </div>
      `;
    }
    if (this.shape === "square" && !this.picture && !this.icon) {
      // The square (D4a-square, 2026-12-28): the disc's fill, ring and inner ring on a rounded square, a city line's
      // sign. The arrow, pulse and delay badge as on the pill. With its label as a heading tag it is empty.
      const sw = tag ? this.size : squareWidthPx(this.title, this.size);
      return html`
        <div
          class="marker square ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="background-color: ${this.color}; ${ringStyle(this.color, this.ringColor, this.ringWidth)}${innerRingStyle(this.innerRingColor, this.innerRingWidth)} ${labelTextStyle(this.color, this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${sw}px; border-radius: ${+(this.size * SQUARE_RADIUS).toFixed(2)}px;${pillLeftStyle(sw, this.size)}"
          @click=${this._badgeTap}
          >
          ${this._pulse(sw)}
          ${tag ? this._tag() : this._edgeArrow(sw, squareEdgePx(this.arrow, sw, this.size))}
          ${tag ? this._delayOpposite() : this._inner(sw)}
        </div>
      `;
    }
    if (this.shape === "bus" && !this.picture && !this.icon) {
      // The bus (D4a-bus, 2026-12-21): seen from the side, its body `size` tall and as wide as its label and
      // windscreen, centred on the icon box, the wheels below it; upright, facing east or west. The arrow, pulse and
      // delay badge as on the pill. With its label as a heading tag the body is empty.
      const bw = busWidthPx(tag ? "" : this.title, this.size);
      return html`
        <div
          class="marker bus ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="${labelTextStyle(this.color, this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${bw}px;${pillLeftStyle(bw, this.size)}"
          @click=${this._badgeTap}
          >
          ${this._pulse(bw)}
          ${this._bus(bw)}
          ${tag ? this._tag() : this._edgeArrow(bw, busEdgePx(this.arrow, bw, this.size))}
          ${tag ? this._delayOpposite() : this._inner(bw)}
        </div>
      `;
    }
    // A symbol in the disc (D4a `marker_symbol`) replaces the label inside it;
    // the delay badge stays. Not on a picture or an icon.
    const sym = this.symbol === "star" && !this.picture && !this.icon;
    // A bare picture (D4a-picture): no disc and no ring behind it, not
    // clipped, and its delay beside it - opposite its tag, else east.
    const bare = this._bare();
    const disc = bare ? "background-color: transparent; border-color: transparent;"
      : `background-color: ${this.color}; ${ringStyle(this.color, this.ringColor, this.ringWidth)}${this.picture ? "" : innerRingStyle(this.innerRingColor, this.innerRingWidth)}`;
    return html`
        <div
          class="marker ${this.picture ? "picture" : ""}${bare ? " bare" : ""}  ${this.extraCssClasses ? this.extraCssClasses : ""}"
          style="${disc} ${labelTextStyle(this.color, this.labelColor, this.labelOutline)} height: ${this.size}px; width: ${this.size}px; ${this.picture ? groundShadowStyle(this.groundShadow, this.size) : ""}"
          @click=${this._badgeTap}
          >
          ${this._pulse()}
          ${sym ? this._discStar() : ""}
          ${tag ? this._tag() : this._arrow()}
          ${bare ? html`${this._inner()}${tag ? this._delayOpposite() : this._delayAt(TAG_DEFAULT_ANGLE)}`
            : tag ? this._delayOpposite() : sym ? this._withBadge("") : this._inner()}
        </div>
      `;
  };

  /**
   * Whether the label is drawn as a heading tag: asked for, there is a label
   * to draw, and the marker is not a picture or an icon.
   * @returns {boolean}
   */
  _tagMode() {
    if (this.labelPlacement !== "heading" || this.icon || (this.picture && !this._bare())) return false;
    return typeof this.title === "string" && this.title.trim() !== "";
  }

  /**
   * Whether the picture is drawn bare (D4a-picture): the card's Entity says
   * so (`bare-picture="true"`, display state or attribute with the entity's
   * own picture). Any other picture keeps its round, clipped disc.
   * @returns {boolean}
   */
  _bare() {
    return Boolean(this.picture) && this.barePicture === "true";
  }

  /**
   * The label as an upright tag outside the marker on the side it is heading
   * (Lee 2026-10-11 00:18, 00:33, option 2): the band colour (the ring, else
   * the fill), the label colour (else black or white by contrast, tagInk),
   * a black edge. It follows the
   * same angle as the arrow it replaces, so while the marker slides along
   * its track the tag sits on the line ahead; it moves round the marker with
   * the arrow's transition time.
   * @returns {unknown}
   */
  _tag() {
    const g = headingTag(this.arrow, this.size, this.title);
    const ring = typeof this.ringColor === "string" ? this.ringColor.trim() : "";
    const fill = ring !== "" ? ring : this.color;
    const l = typeof this.labelColor === "string" ? this.labelColor.trim() : "";
    const ink = l !== "" ? l : tagInk(fill);
    const t = Number(this.rotationTransition);
    const secs = Number.isFinite(t) && t >= 0 ? t : 0;
    return html`<div class="heading-tag" style="left: calc(50% + ${g.x}px); top: calc(50% + ${g.y}px); height: ${g.h}px; padding: 0 ${g.pad}px; font-size: ${g.font}px; line-height: ${g.h - 3}px; background-color: ${fill}; color: ${ink}; transition: left ${secs}s linear, top ${secs}s linear;">${this.title.trim()}</div>`;
  }

  /**
   * The delay badge in tag mode: on the side OPPOSITE the tag, so the two
   * never collide (Lee 2026-10-11 00:33, the fix that came with option 2).
   * Its colour is the lateness level's, with the default dark outline, as
   * beside a label. Nothing on time.
   * @returns {unknown}
   */
  _delayOpposite() {
    const a = this.arrow == null || String(this.arrow).trim() === "" || !Number.isFinite(Number(this.arrow))
      ? TAG_DEFAULT_ANGLE : Number(this.arrow);
    return this._delayAt(a + 180);
  }

  /**
   * The delay as plain text outside the marker at `angle` (0 north,
   * clockwise): opposite a heading tag, or east of a bare picture with no
   * tag (D4a-picture; Lee 2026-10-15 03:38). Nothing on time.
   * @param {number} angle
   * @returns {unknown}
   */
  _delayAt(angle) {
    const text = typeof this.delayBadge === "string" ? this.delayBadge.trim() : "";
    const color = latenessColor(this.delayLevel);
    if (text === "" || color === "") return "";
    const g = headingTag(angle, this.size, text, true);
    const t = Number(this.rotationTransition);
    const secs = Number.isFinite(t) && t >= 0 ? t : 0;
    // Its own class, not .delay-badge: that one is placed after the label
    // (LATENESS_CSS, appended last, would win over these rules).
    return html`<span class="heading-delay" style="left: calc(50% + ${g.x}px); top: calc(50% + ${g.y}px); font-size: ${g.font}px; color: ${color}; text-shadow: ${LABEL_OUTLINE}; transition: left ${secs}s linear, top ${secs}s linear;">${text}</span>`;
  }

  /**
   * The maple-leaf marker under its label (Lee 2026-10-11 00:02): a band of
   * MAPLE_BAND in the ring colour (else the fill), inside it the disc in the
   * fill outlined black, and the leaf, MAPLE_LEAF_SIZE of the marker tall,
   * in `marker_symbol_color` (else red) outlined in
   * `marker_symbol_outline_color` (else black). The other direction is the
   * EMITTER's: it swaps the fill and the ring and sends a white outline.
   * @returns {unknown}
   */
  _maple() {
    const r = this.size / 2;
    const ring = typeof this.ringColor === "string" ? this.ringColor.trim() : "";
    const band = ring !== "" ? ring : this.color;
    const sym = typeof this.symbolColor === "string" && this.symbolColor.trim() !== "" ? this.symbolColor.trim() : MAPLE_LEAF_COLOR;
    const line = typeof this.symbolOutline === "string" && this.symbolOutline.trim() !== "" ? this.symbolOutline.trim() : MAPLE_LEAF_OUTLINE;
    const leafH = this.size * MAPLE_LEAF_SIZE;
    const leafW = leafH * MAPLE_LEAF_ASPECT;
    return html`
      <svg class="maple-shape" width="${this.size}" height="${this.size}" viewBox="${-r} ${-r} ${2 * r} ${2 * r}">
        <circle r="${r}" fill="${band}"></circle>
        <circle r="${+(r - mapleBandPx(this.size)).toFixed(2)}" fill="${this.color}" stroke="${MAPLE_EDGE_COLOR}" stroke-width="1"></circle>
        <svg class="maple-leaf" x="${+(-leafW / 2).toFixed(2)}" y="${+(-leafH / 2).toFixed(2)}" width="${+leafW.toFixed(2)}" height="${+leafH.toFixed(2)}" viewBox="${MAPLE_LEAF_VIEWBOX}" overflow="visible">
          <path d="${MAPLE_LEAF_PATH}" fill="${sym}" stroke="${line}" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linejoin="round"></path>
        </svg>
      </svg>`;
  }

  /**
   * The shamrock under its label (D4a-shamrock): every part drawn twice, first in the outline colour
   * (`marker_ring_color`, else the fill) with a stroke of twice the edge, then in the fill on top, so only the
   * union's outside edge shows. The stem likewise.
   * @returns {unknown}
   */
  _shamrock() {
    const ring = typeof this.ringColor === "string" ? this.ringColor.trim() : "";
    const edge = ring !== "" ? ring : this.color;
    const w = +((shamrockEdgePx(this.size, this.ringWidth) * 200) / (this.size || 24)).toFixed(2);
    const parts = shamrockParts();
    const draw = (fill, stroke, sw) => parts.map((p) => p.circle
      ? svg`<circle cx="${p.circle[0]}" cy="${p.circle[1]}" r="${p.circle[2]}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"></circle>`
      : svg`<polygon points="${p.polygon}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"></polygon>`);
    return html`
      <svg class="shamrock-shape" width="${this.size}" height="${this.size}" viewBox="-100 -100 200 200">
        <path d="${SHAMROCK_STEM}" fill="none" stroke="${edge}" stroke-width="${SHAMROCK_STEM_WIDTH + 2 * w}" stroke-linecap="round"></path>
        ${draw(edge, edge, 2 * w)}
        <path d="${SHAMROCK_STEM}" fill="none" stroke="${this.color}" stroke-width="${SHAMROCK_STEM_WIDTH}" stroke-linecap="round"></path>
        ${draw(this.color, "none", 0)}
      </svg>`;
  }

  _badgeTap(ev) {
    // A marker with `marker_info` (D4e): the click goes on to Leaflet's marker, which opens the popup.
    if (this.info === "true") return;
    ev.stopPropagation();
    if (this.entityId) {
      // https://developers.home-assistant.io/blog/2023/07/07/action-event-custom-cards/
      const actions = {
        entity: this.entityId,
        // Passed from entity
        tap_action: this.tapAction
      };

      const event = new Event('hass-action', {bubbles: true, composed: true});
      event.detail = { config: actions, action: 'tap'};
      this.dispatchEvent(event);
    }
  }

  /**
   * A small arrow outside the disc's edge, pointing along `arrow` degrees
   * (0 = north, clockwise). Only its frame turns: the disc and the label
   * stay upright, which is the point (backlog 238). Not drawn on a picture
   * marker - `.marker.picture` clips its overflow, and a picture turns
   * itself with rotation_attribute - nor without an angle.
   * @returns {unknown}
   */
  _arrow() {
    const style = arrowStyle(this.arrow, this.rotationTransition);
    if (!style || this.picture) return "";
    const own = typeof this.arrowColor === "string" ? this.arrowColor.trim() : "";
    const c = typeof this.color === "string" ? this.color.trim() : "";
    const fill = own !== "" ? own : c !== "" && c.toLowerCase() !== "transparent" ? c : "currentColor";
    const ol = typeof this.arrowOutline === "string" ? this.arrowOutline.trim() : "";
    const stroke = ol !== "" ? ol : "rgba(0, 0, 0, 0.8)";
    const { w, h } = arrowSize(this.size);
    // The frame fills the PADDING box, inside the ring, so the arrow is lifted
    // by the ring's DRAWN width to sit on the disc's outer edge whatever the width.
    const ring = drawnBorderPx(ringWidthPx(this.ringWidth));
    return html`
      <div class="arrow-frame" style="${style}">
        <svg class="arrow" width="${w}" height="${h}" viewBox="0 0 10 7.5"
             style="top: ${-h - ring}px; margin-left: ${-w / 2}px;">
          <path d="M5 0.6 L9.4 6.9 L0.6 6.9 Z" fill="${fill}"
                stroke="${stroke}" stroke-width="1" stroke-linejoin="round"></path>
        </svg>
      </div>`;
  }

  /**
   * What is drawn OVER a threat's picture (06_MAP_CONTRACT.md D4a-state, D2 `course_source`; util/Threat.js): a
   * presumed course's hollow arrow outside the disc, an X when eliminated, a signal-lost badge when lost, a "?" with no course. A
   * sibling of the disc, so the disc's clipping does not cut it; it covers the icon's box and takes no pointer.
   * Empty for every other marker, which then renders exactly as before.
   * @returns {unknown}
   */
  _threatOverlay() {
    if (!this.picture) return "";
    const s = Number(this.size) > 0 ? Number(this.size) : 24;
    const arrow = this.pictureArrow === "true" ? this._threatArrow(s) : "";
    const x = this.markerState === "eliminated" ? this._threatX(s) : "";
    const badge = this.markerState === "lost" ? this._lostBadge(s) : "";
    const q = this.noCourse === "true" ? this._noCourse(s) : "";
    if (arrow === "" && x === "" && badge === "" && q === "") return "";
    return html`<div class="threat-overlay" style="width: ${s}px; height: ${s}px;">${arrow}${x}${badge}${q}</div>`;
  }

  /**
   * A presumed course (D2 `course_source: presumed`): a HOLLOW arrow, outline only, the ink over a white casing, just
   * outside the disc, turned by `arrow` (the threat's course_deg, or the dashboard's arrow_attribute). A reported
   * course has none: the picture turns to it (decided 2026-12-03 18:00).
   * @param {number} s the marker's size
   * @returns {unknown}
   */
  _threatArrow(s) {
    const style = arrowStyle(this.arrow, this.rotationTransition);
    if (!style) return "";
    const { w, h } = arrowSize(s);
    return html`
      <div class="arrow-frame" style="${style}">
        <svg class="arrow threat-arrow" width="${w}" height="${h}" viewBox="0 0 10 7.5"
             style="top: ${-h - 2}px; margin-left: ${-w / 2}px; overflow: visible;">
          <path d="M5 1.2 L8.8 6.6 L1.2 6.6 Z" fill="none" stroke="${THREAT_CASING}" stroke-width="${HOLLOW_CASING}"
                stroke-linejoin="round"></path>
          <path d="M5 1.2 L8.8 6.6 L1.2 6.6 Z" fill="none" stroke="${THREAT_INK}" stroke-width="${HOLLOW_LINE}"
                stroke-linejoin="round"></path>
        </svg>
      </div>`;
  }

  /**
   * The X over an eliminated threat.
   * @param {number} s the marker's size
   * @returns {unknown}
   */
  _threatX(s) {
    return html`
      <svg class="threat-x" width="${s}" height="${s}" viewBox="0 0 100 100">
        <path d="M18 18 L82 82 M82 18 L18 82" stroke="${THREAT_CASING}" stroke-width="20" stroke-linecap="round"></path>
        <path d="M18 18 L82 82 M82 18 L18 82" stroke="${THREAT_INK}" stroke-width="12" stroke-linecap="round"></path>
      </svg>`;
  }

  /**
   * The signal-lost badge over the upper-right corner, three-fifths of the marker across and never under 18 px
   * (decided 2026-12-03 18:00: readable at map size).
   * @param {number} s the marker's size
   * @returns {unknown}
   */
  _lostBadge(s) {
    const d = Math.max(LOST_BADGE_MIN, Math.round(s * LOST_BADGE_SCALE));
    return html`
      <svg class="threat-lost" width="${d}" height="${d}" viewBox="-10 -10 20 20" style="right: ${-Math.round(d * 0.3)}px; top: ${-Math.round(d * 0.3)}px;">
        <circle r="9" fill="${THREAT_CASING}" stroke="${THREAT_INK}" stroke-width="1.4"></circle>
        <circle cy="2" r="1.3" fill="${THREAT_INK}"></circle>
        <path d="M-3 2 A3 3 0 0 1 3 2 M-6 2 A6 6 0 0 1 6 2" fill="none" stroke="${THREAT_INK}" stroke-width="1.5"></path>
        <path d="M-7 6 L7 -7" stroke="#C62828" stroke-width="1.8" stroke-linecap="round"></path>
      </svg>`;
  }

  /**
   * The "?" with no course, a white disc at the centre.
   * @param {number} s the marker's size
   * @returns {unknown}
   */
  _noCourse(s) {
    const d = Math.max(12, Math.round(s * 0.48));
    return html`
      <svg class="threat-q" width="${d}" height="${d}" viewBox="-10 -10 20 20" style="left: ${(s - d) / 2}px; top: ${(s - d) / 2}px;">
        <circle r="9" fill="${THREAT_CASING}" stroke="${THREAT_INK}" stroke-width="1.4"></circle>
        <text y="5" text-anchor="middle" font-size="14" font-weight="700" font-family="sans-serif" fill="${THREAT_INK}">?</text>
      </svg>`;
  }

  /**
   * The arrow of a pill, a square or a bus (D4a-pill, D4a-square, D4a-bus): its frame is a square as wide as the marker, centred on it and
   * turned as the disc's; the arrow sits on the shape's outer edge along the bearing (pillEdgePx, squareEdgePx,
   * busEdgePx), not on a circle. Colours as the disc's arrow. Nothing without an angle.
   * @param {number} pw the marker's width
   * @param {number} d from its centre to its edge along the bearing, px
   * @returns {unknown}
   */
  _edgeArrow(pw, d) {
    const style = arrowStyle(this.arrow, this.rotationTransition);
    if (!style) return "";
    const own = typeof this.arrowColor === "string" ? this.arrowColor.trim() : "";
    const c = typeof this.color === "string" ? this.color.trim() : "";
    const fill = own !== "" ? own : c !== "" && c.toLowerCase() !== "transparent" ? c : "currentColor";
    const ol = typeof this.arrowOutline === "string" ? this.arrowOutline.trim() : "";
    const stroke = ol !== "" ? ol : "rgba(0, 0, 0, 0.8)";
    const { w, h } = arrowSize(this.size);
    return html`
      <div class="arrow-frame" style="${style} inset: auto; left: 50%; top: 50%; width: ${pw}px; height: ${pw}px; margin-left: ${-pw / 2}px; margin-top: ${-pw / 2}px;">
        <svg class="arrow" width="${w}" height="${h}" viewBox="0 0 10 7.5"
             style="top: ${+(pw / 2 - d - h).toFixed(2)}px; margin-left: ${-w / 2}px;">
          <path d="M5 0.6 L9.4 6.9 L0.6 6.9 Z" fill="${fill}"
                stroke="${stroke}" stroke-width="1" stroke-linejoin="round"></path>
        </svg>
      </div>`;
  }

  /**
   * The bus under its label (D4a-bus): the body in `marker_color` outlined in `marker_ring_color` (else the fill),
   * its windscreen, and two wheels ringed white so they show on a dark map. Mirrored when it runs west.
   * @param {number} w its width
   * @returns {unknown}
   */
  _bus(w) {
    const ring = typeof this.ringColor === "string" && this.ringColor.trim() !== "" ? this.ringColor.trim() : this.color;
    const line = drawnBorderPx(ringWidthPx(this.ringWidth));
    const b = busParts(w, this.size, line);
    return html`
      <svg class="bus-shape" width="${w}" height="${this.size}" viewBox="0 0 ${w} ${this.size}"
           style="${busFacesWest(this.arrow) ? "transform: scaleX(-1);" : ""}">
        <path d="${b.body}" fill="${this.color}" stroke="${ring}" stroke-width="${line}" stroke-linejoin="round"></path>
        <path d="${b.glass}" fill="${BUS_GLASS}"></path>
        <circle cx="${b.wheels[0]}" cy="${b.wheelY}" r="${b.wheelR}" fill="#1B1B1B" stroke="#FFFFFF" stroke-width="1"></circle>
        <circle cx="${b.wheels[0]}" cy="${b.wheelY}" r="${+(b.wheelR * 0.38).toFixed(2)}" fill="#D9D9D9"></circle>
        <circle cx="${b.wheels[1]}" cy="${b.wheelY}" r="${b.wheelR}" fill="#1B1B1B" stroke="#FFFFFF" stroke-width="1"></circle>
        <circle cx="${b.wheels[1]}" cy="${b.wheelY}" r="${+(b.wheelR * 0.38).toFixed(2)}" fill="#D9D9D9"></circle>
      </svg>`;
  }

  /**
   * The star itself, under the label: the outer star in the ring colour (the
   * emitter's `marker_ring_color`, else the fill) with a thin white outline,
   * and the inside star, half its area, in the fill (`marker_color`).
   * @returns {unknown}
   */
  _star() {
    const r = this.size / 2;
    const ring = typeof this.ringColor === "string" ? this.ringColor.trim() : "";
    const band = ring !== "" ? ring : this.color;
    return html`
      <svg class="star-shape" width="${this.size}" height="${this.size}" viewBox="${-r} ${-r} ${2 * r} ${2 * r}">
        <polygon points="${starPoints(r)}" fill="${band}" stroke="${STAR_EDGE_COLOR}"
                 stroke-width="${starEdgeWidth(this.size)}" stroke-linejoin="round" paint-order="stroke"></polygon>
        <polygon points="${starPoints(r * STAR_CORE)}" fill="${this.color}"></polygon>
      </svg>`;
  }

  /**
   * The star inside the disc (D4a `marker_symbol: "star"`; Lee 2026-10-11
   * 05:23): the fuller star in `marker_symbol_color` (else white), outlined
   * in `marker_symbol_outline_color` when one is sent (else none), over the
   * disc's padding box - inside the ring, whatever its width.
   * @returns {unknown}
   */
  _discStar() {
    const fill = typeof this.symbolColor === "string" && this.symbolColor.trim() !== "" ? this.symbolColor.trim() : DISC_STAR_COLOR;
    const line = typeof this.symbolOutline === "string" ? this.symbolOutline.trim() : "";
    const r = 100 * DISC_STAR_SIZE;
    return html`
      <svg class="disc-symbol" viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid meet">
        <polygon points="${starPoints(r, STAR_INNER)}" transform="translate(0 ${+(r * DISC_STAR_DROP).toFixed(2)})"
                 fill="${fill}" stroke="${line !== "" ? line : "none"}" stroke-width="1.2"
                 vector-effect="non-scaling-stroke" stroke-linejoin="round"></polygon>
      </svg>`;
  }

  /**
   * What is inside the marker: a picture, an icon, or the label with its delay badge.
   * @param {number} [width] the marker's width where it is wider than its size (a pill)
   * @returns {unknown}
   */
  _inner(width) {
    if(this.picture) {
      const hasLabel = shouldOverlayPictureLabel(this.prefix, this.suffix, this.label);
      return html`
        <div class="entity-picture" style="background-image: url(${this.picture}); ${pictureRotationStyle(this.rotation, this.rotationTransition)}"></div>
        ${hasLabel ? html`
          <div class="picture-label">
            <span class="prefix" style="display: ${this.prefix ? 'initial' : 'none'}">${this.prefix}</span>
            ${this.title}
            <span class="suffix" style="display: ${this.suffix ? 'initial' : 'none'}">${this.suffix}</span>
          </div>
        ` : ''}
      `;
    }
    if(this.icon) {
      return html`<ha-icon icon="${this.icon}" style="color: ${this.color}; --icon-primary-color: ${this.color}; --mdc-icon-size: ${this.size - 10}px;">icon</ha-icon>`
    }
    if (!this.prefix && !this.suffix) {
      if (this.shape === "bus") {
        // Centred on the panel behind the windscreen, not on the whole bus.
        const off = (BUS_FRONT_PX * this.size) / 56;
        return this._withBadge(html`<span class="bus-label" style="left: ${+(busFacesWest(this.arrow) ? off : -off).toFixed(2)}px;">${this.title}</span>`, width);
      }
      const scale = this.shape === "star" ? starLabelScale(this.title) : 1;
      return this._withBadge(scale === 1 ? this.title
        : html`<span class="star-label" style="font-size: ${Math.round(scale * 100)}%;">${this.title}</span>`, width);
    } else {
      return this._withBadge(html`
        <span class="prefix" style="display: ${this.prefix ? 'initial' : 'none'}">${this.prefix}</span>
        ${this.title}
        <span class="suffix" style="display: ${this.suffix ? 'initial' : 'none'}">${this.suffix}</span>
      `, width);
    }
  }

  /**
   * The label with the delay badge after it: "835 +12" (backlog 275). The
   * badge is placed past the right edge of the label or of the disc,
   * whichever is further out, so it is always on the map, never on the fill,
   * and the label itself stays where it was, centred on the disc. Its colour is the lateness
   * level's, outlined with the DEFAULT dark outline whatever the emitter's
   * label outline: an orange outline round an amber badge would hide it.
   * Without a badge the label is returned untouched, so a train on time is
   * drawn exactly as before.
   * @param {unknown} label
   * @param {number} [width] the marker's width where it is wider than its size (a pill): the box is at least that
   * @returns {unknown}
   */
  _withBadge(label, width) {
    const text = typeof this.delayBadge === "string" ? this.delayBadge.trim() : "";
    const color = latenessColor(this.delayLevel);
    if (text === "" || color === "") return label;
    // At least as wide as the disc and the arrow's reach, text centred: the
    // badge then starts past both even when the label fits inside the disc.
    // Without this a short label put the badge ON the fill - amber "+6" on
    // Lakeshore orange, seen live 2026-10-04 on NICTD 515 - and the next try
    // put it on that train's eastward arrow.
    // (A picture marker never gets here: _inner() draws its own label.)
    const hasArrow = Boolean(arrowStyle(this.arrow, this.rotationTransition));
    const minW = badgeMinWidth(this.size, hasArrow, this.ringWidth, width);
    return html`<span class="label-with-badge" style="min-width: ${minW}px;">${label}<span class="delay-badge" style="color: ${color}; text-shadow: ${LABEL_OUTLINE};">${text}</span></span>`;
  }

  /**
   * The slow pulse on a train that is late AND stalled (backlog 275): a ring
   * outside the disc and its halo, in the lateness colour, growing and fading;
   * a still ring under prefers-reduced-motion. The fill and the halo do not
   * change. Not on a picture marker, which clips its overflow.
   * @param {number} [width] a pill's width: its pulse grows by the same pixels on every side (pillPulseStyle)
   * @returns {unknown}
   */
  _pulse(width) {
    if (this.pulse !== "true" || (this.picture && !this._bare())) return "";
    const color = latenessColor(this.delayLevel);
    if (color === "") return "";
    // The ring is inside the border box: start the pulse 2 px outside the
    // DRAWN halo, whatever its width.
    const out = drawnBorderPx(ringWidthPx(this.ringWidth)) + 2;
    return html`<div class="stall-pulse" style="inset: ${-out}px; border-color: ${color};${width ? pillPulseStyle(width, this.size, out) : ""}"></div>`;
  }

  static get styles() {
    return [css`
      .marker {
        display: flex;
        justify-content: center;
        align-items: center;
        box-sizing: border-box;
        width: 48px;
        height: 48px;
        font-size: var(--ha-marker-font-size, 1.5em);
        border-radius: var(--ha-marker-border-radius, 50%);
        border: 1px solid var(--ha-marker-color, var(--primary-color));
        color: var(--primary-text-color);
        background-color: var(--card-background-color);
        position: relative;
      }
      .arrow-frame {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
      .arrow {
        position: absolute;
        left: 50%;
        overflow: visible;
      }
      .marker.picture {
        overflow: hidden;
      }
      /* A threat's overlay (util/Threat.js): over the icon's box, beside the clipped disc, no pointer. */
      .threat-overlay {
        position: absolute;
        left: 0;
        top: 0;
        pointer-events: none;
        overflow: visible;
      }
      .threat-x, .threat-lost, .threat-q {
        position: absolute;
        overflow: visible;
      }
      .threat-x {
        left: 0;
        top: 0;
      }
      /* D4a-picture: a bare picture is not clipped, so its tag, delay and
         pulse outside the marker show. */
      .marker.picture.bare {
        overflow: visible;
      }
      .marker.star {
        background: transparent;
        border: none;
        border-radius: 0;
        font-weight: 700;
        isolation: isolate;
      }
      .star-shape {
        position: absolute;
        inset: 0;
        overflow: visible;
        pointer-events: none;
        z-index: -1;
      }
      .marker.shamrock {
        background: transparent;
        border: none;
        border-radius: 0;
        font-weight: 700;
        isolation: isolate;
      }
      .shamrock-shape {
        position: absolute;
        inset: 0;
        overflow: visible;
        pointer-events: none;
        z-index: -1;
      }
      .marker.maple {
        background: transparent;
        border: none;
        border-radius: 0;
        font-weight: 700;
        isolation: isolate;
      }
      /* D4a-bus: the shape is drawn in SVG under the label. Its stall pulse is a rounded box, scaled as the pill's. */
      .marker.bus {
        background: transparent;
        border: none;
        border-radius: 0;
        white-space: nowrap;
        isolation: isolate;
      }
      .bus-shape {
        position: absolute;
        inset: 0;
        overflow: visible;
        pointer-events: none;
        z-index: -1;
      }
      .bus-label {
        position: relative;
      }
      /* D4a-pill: a stadium; the render sets its width and centres it on the icon box. The stall pulse follows its
         shape (LATENESS_CSS's 50% would be an ellipse round a pill). */
      .marker.pill {
        border-radius: 999px;
        white-space: nowrap;
      }
      .marker.pill .stall-pulse {
        border-radius: 999px;
        animation-name: ltmc-stall-pulse-pill;
      }
      .marker.square {
        white-space: nowrap;
      }
      .marker.square .stall-pulse,
      .marker.bus .stall-pulse {
        border-radius: 8px;
        animation-name: ltmc-stall-pulse-pill;
      }
      @keyframes ltmc-stall-pulse-pill {
        0% { transform: scale(1); opacity: 1; }
        80% { transform: scale(var(--ltmc-pulse-sx, 1.8), 1.8); opacity: 0; }
        100% { transform: scale(var(--ltmc-pulse-sx, 1.8), 1.8); opacity: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .marker.pill .stall-pulse {
          animation: none;
          transform: scale(var(--ltmc-pulse-sx-rm, 1.4), 1.4);
        }
        .marker.square .stall-pulse,
        .marker.bus .stall-pulse {
          animation: none;
          transform: scale(var(--ltmc-pulse-sx-rm, 1.4), 1.4);
        }
      }
      .alt-wrap {
        position: relative;
      }
      .alt-layer {
        position: absolute;
        inset: 0;
        animation-iteration-count: infinite;
        animation-timing-function: ease-in-out;
      }
      .alt-a {
        animation-name: ltmc-alt-a;
      }
      .alt-b {
        animation-name: ltmc-alt-b;
        opacity: 0;
      }
      @keyframes ltmc-alt-a {
        0%, 37.5% { opacity: 1; }
        50%, 87.5% { opacity: 0; }
        100% { opacity: 1; }
      }
      @keyframes ltmc-alt-b {
        0%, 37.5% { opacity: 0; }
        50%, 87.5% { opacity: 1; }
        100% { opacity: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .alt-a {
          animation: none;
          opacity: 1;
        }
        .alt-b {
          display: none;
        }
      }
      .disc-symbol {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
        pointer-events: none;
      }
      .maple-shape {
        position: absolute;
        inset: 0;
        overflow: visible;
        pointer-events: none;
        z-index: -1;
      }
      .heading-tag {
        position: absolute;
        transform: translate(-50%, -50%);
        box-sizing: border-box;
        border: 1.5px solid #000000;
        border-radius: 999px;
        font-weight: 800;
        white-space: nowrap;
        text-align: center;
        text-shadow: none;
        pointer-events: none;
        z-index: 1;
      }
      .heading-delay {
        position: absolute;
        transform: translate(-50%, -50%);
        line-height: 1;
        font-weight: 700;
        white-space: nowrap;
        pointer-events: none;
        z-index: 1;
      }
      .entity-picture {
        background-size: cover;
        height: 100%;
        width: 100%;
      }
      .picture-label {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        background: rgba(0, 0, 0, 0.6);
        color: white;
        padding: 2px 4px;
        font-size: 0.7em;
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .marker.dark {
        color: #ffffff;
        background: #1c1c1c;
      }
      /* The star and the maple leaf draw their own shape: no dark square
         behind them in dark mode. Seen on the look page 2026-10-11: every
         Amtrak star stood on a #1c1c1c square in dark mode, since the star
         (64d611a), because this rule comes after .marker.star. */
      .marker.star.dark,
      .marker.shamrock.dark,
      .marker.maple.dark,
      .marker.bus.dark {
        background: transparent;
      }
      .prefix {
        margin-right: var(--ha-marker-prefix-margin, 2px);
      }
      .suffix {
        margin-left: var(--ha-marker-suffix-margin, 2px);
      }
    `, unsafeCSS(LATENESS_CSS)];
  }
}
