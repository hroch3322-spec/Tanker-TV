/**
 * Day/night terminator geometry for the map overlay.
 * Uses the classic geometric terminator (sun altitude 0°). Pumpkin is the same
 * terminator thirty minutes earlier — everywhere that has already hit sunset+30.
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export type LatLon = { lat: number; lon: number };

export type TerminatorBands = {
  /** Night side of sunset (light gray). */
  afterSunset: GeoJSON.Feature;
  /** Night side of pumpkin (darker gray). */
  afterPumpkin: GeoJSON.Feature;
  sunsetLine: GeoJSON.Feature;
  pumpkinLine: GeoJSON.Feature;
};

/** Subsolar point at `when` (NOAA-style declination + equation of time). */
export function subsolarPoint(when: Date): LatLon {
  const y = when.getUTCFullYear();
  const start = Date.UTC(y, 0, 0);
  const doy =
    Math.floor((Date.UTC(y, when.getUTCMonth(), when.getUTCDate()) - start) / 86400000) +
    (when.getUTCHours() + when.getUTCMinutes() / 60 + when.getUTCSeconds() / 3600) / 24;
  const g = ((2 * Math.PI) / 365) * (doy - 1);
  const eqt =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const minutes = when.getUTCHours() * 60 + when.getUTCMinutes() + when.getUTCSeconds() / 60;
  const lon = wrapLon(-(minutes - 720 + eqt) / 4);
  return { lat: decl * DEG, lon };
}

function wrapLon(lon: number): number {
  let x = lon;
  while (x < -180) x += 360;
  while (x > 180) x -= 360;
  return x;
}

/**
 * Geometric terminator latitude at `lon` for a given subsolar point.
 * Classic form: φ = atan(-cos(H) / tan(δ)), H = lon − sunLon.
 */
export function terminatorLatAt(lon: number, sun: LatLon): number {
  const dec = sun.lat * RAD;
  if (Math.abs(Math.cos(dec)) < 1e-12) return sun.lat >= 0 ? -90 : 90;
  const ha = (lon - sun.lon) * RAD;
  const lat = Math.atan((-Math.cos(ha)) / Math.tan(dec)) * DEG;
  if (!Number.isFinite(lat)) return sun.lat >= 0 ? -90 : 90;
  return Math.max(-90, Math.min(90, lat));
}

/** Ordered terminator samples west→east as [lon, lat] (GeoJSON order). */
export function terminatorCoords(when: Date, stepDeg = 2): [number, number][] {
  const sun = subsolarPoint(when);
  const pts: [number, number][] = [];
  for (let lon = -180; lon <= 180; lon += stepDeg) {
    pts.push([lon, terminatorLatAt(lon, sun)]);
  }
  return pts;
}

function nightPoleLat(sun: LatLon): number {
  // Northern summer → night in the south.
  return sun.lat >= 0 ? -90 : 90;
}

/** Closed night-side polygon ring as [lon, lat][]. */
export function nightPolygonCoords(when: Date, stepDeg = 2): [number, number][] {
  const sun = subsolarPoint(when);
  const line = terminatorCoords(when, stepDeg);
  if (line.length < 3) return [];
  const pole = nightPoleLat(sun);
  const ring: [number, number][] = [...line];
  ring.push([180, pole], [-180, pole], line[0]);
  return ring;
}

function lineFeature(coords: [number, number][], kind: string): GeoJSON.Feature {
  return {
    type: "Feature",
    properties: { kind },
    geometry: { type: "LineString", coordinates: coords },
  };
}

function polyFeature(ring: [number, number][], kind: string): GeoJSON.Feature {
  return {
    type: "Feature",
    properties: { kind },
    geometry: { type: "Polygon", coordinates: ring.length ? [ring] : [] },
  };
}

/**
 * Sunset terminator at `when`, pumpkin terminator at `when - 30 minutes`.
 * Fills: after sunset (light), after pumpkin (darker).
 */
export function terminatorBands(when: Date = new Date(), stepDeg = 2): TerminatorBands {
  const pumpkinWhen = new Date(when.getTime() - 30 * 60000);
  const sunsetLine = terminatorCoords(when, stepDeg);
  const pumpkinLine = terminatorCoords(pumpkinWhen, stepDeg);
  const afterSunset = nightPolygonCoords(when, stepDeg);
  const afterPumpkin = nightPolygonCoords(pumpkinWhen, stepDeg);
  return {
    afterSunset: polyFeature(afterSunset, "afterSunset"),
    afterPumpkin: polyFeature(afterPumpkin, "afterPumpkin"),
    sunsetLine: lineFeature(sunsetLine, "sunset"),
    pumpkinLine: lineFeature(pumpkinLine, "pumpkin"),
  };
}

export function terminatorCollection(when: Date = new Date(), stepDeg = 2): GeoJSON.FeatureCollection {
  const b = terminatorBands(when, stepDeg);
  return {
    type: "FeatureCollection",
    features: [b.afterSunset, b.afterPumpkin, b.sunsetLine, b.pumpkinLine],
  };
}
