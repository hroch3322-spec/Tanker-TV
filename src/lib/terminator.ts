/**
 * Day/night geometry for the map overlay. The sunset line is where the sun is
 * 0.833° below the horizon. Pumpkin is that line 30 minutes earlier.
 */
import { hourAngle, RAD, subsolar, SUNSET_ALT, wrap180 } from "./sun";

export type LatLon = { lat: number; lon: number };
type Pt = [number, number];

export type TerminatorBands = {
  afterSunset: GeoJSON.Feature;
  afterPumpkin: GeoJSON.Feature;
  sunsetLine: GeoJSON.Feature;
  pumpkinLine: GeoJSON.Feature;
};

export const subsolarPoint = (when: Date): LatLon => subsolar(when.getTime());

/** Latitude of the sunset line on meridian `lon`, nearest the equator side. */
export function terminatorLatAt(lon: number, sun: LatLon): number {
  const d = sun.lat * RAD, h = (lon - sun.lon) * RAD;
  const a = Math.sin(d), b = Math.cos(d) * Math.cos(h);
  const r = Math.hypot(a, b), k = Math.sin(SUNSET_ALT * RAD) / r;
  const mid = Math.atan2(a, b) / RAD;
  const half = Math.acos(Math.max(-1, Math.min(1, k))) / RAD;
  const cands = [mid - half, mid + half].map((x) => (x > 90 ? x - 360 : x < -270 ? x + 360 : x));
  const hit = cands.find((x) => x >= -90 && x <= 90);
  return hit ?? (sun.lat >= 0 ? -90 : 90);
}

const EDGE = 89.9;

/** Night outline around the antisolar meridian, in unwrapped longitudes. */
function outline(when: Date, step: number) {
  const sun = subsolar(when.getTime());
  const anti = wrap180(sun.lon + 180);
  const lats: number[] = [];
  for (let y = -EDGE; y < EDGE; y += step) lats.push(y);
  lats.push(EDGE);
  // Half-width of night at each latitude, in degrees of longitude.
  const half = (y: number) => {
    const ha = hourAngle(y, sun.lat, SUNSET_ALT);
    if (ha != null) return 180 - ha;
    return y * sun.lat > 0 ? 0 : 180;
  };
  const west: Pt[] = [], east: Pt[] = [];
  let prev = half(lats[0]);
  const add = (y: number, w: number) => { west.push([anti - w, y]); east.push([anti + w, y]); };
  add(lats[0], prev);
  for (let i = 1; i < lats.length; i++) {
    const w = half(lats[i]);
    const edge = (v: number) => v === 0 || v === 180;
    if (edge(prev) !== edge(w)) {
      // Find where the line meets the pole cap.
      let lo = lats[i - 1], hi = lats[i];
      for (let k = 0; k < 20; k++) { const mid = (lo + hi) / 2; if (edge(half(mid)) === edge(prev)) lo = mid; else hi = mid; }
      add(lo, edge(prev) ? prev : w);
    }
    add(lats[i], w);
    prev = w;
  }
  const open = west.map((p, i) => p[0] !== east[i][0]);
  const a = Math.max(0, open.indexOf(true)), b = open.lastIndexOf(true);
  return { west: west.slice(a, b + 1), east: east.slice(a, b + 1) };
}

const moved = (pts: Pt[], dx: number): Pt[] => pts.map(([x, y]) => [x + dx, y]);
/** Copies keep the shape whole across the date line. */
const COPIES = [-360, 0, 360];

function band(when: Date, step: number, fill: string, line: string): [GeoJSON.Feature, GeoJSON.Feature] {
  const { west, east } = outline(when, step);
  const ring = [...west, ...east.slice().reverse(), west[0]];
  return [
    { type: "Feature", properties: { kind: fill }, geometry: { type: "MultiPolygon", coordinates: COPIES.map((dx) => [moved(ring, dx)]) } },
    { type: "Feature", properties: { kind: line }, geometry: { type: "MultiLineString", coordinates: COPIES.flatMap((dx) => [moved(west, dx), moved(east, dx)]) } },
  ];
}

export function terminatorBands(when: Date = new Date(), step = 0.5): TerminatorBands {
  const [afterSunset, sunsetLine] = band(when, step, "afterSunset", "sunset");
  const [afterPumpkin, pumpkinLine] = band(new Date(when.getTime() - 30 * 60000), step, "afterPumpkin", "pumpkin");
  return { afterSunset, afterPumpkin, sunsetLine, pumpkinLine };
}

export function terminatorCollection(when: Date = new Date(), step = 0.5): GeoJSON.FeatureCollection {
  const b = terminatorBands(when, step);
  return { type: "FeatureCollection", features: [b.afterSunset, b.afterPumpkin, b.sunsetLine, b.pumpkinLine] };
}
