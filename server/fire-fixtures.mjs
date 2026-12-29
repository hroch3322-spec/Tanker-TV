/** Made-up tracks, fires, and TFRs for tests. Positions are NM east and north of an origin. */
import { meanSeaLevel } from "egm96-universal";

export const GROUND = 5000;
export const T0 = Date.parse("2026-07-15T20:00:00Z");
export const OPEN = { lat: 38, lon: -115.75 };
const DAY = 86400000;

export function at(x, y, o = OPEN) {
  return { lat: o.lat + y / 60, lon: o.lon + x / (60 * Math.cos((o.lat * Math.PI) / 180)) };
}

/** Fly through waypoints [x, y, agl, kt?] with a point every `step` ms. */
export function fly(way, { o = OPEN, t0 = T0, step = 10000, ground = GROUND, land = true } = {}) {
  const pts = [];
  let t = t0;
  const push = (x, y, agl, gs) => pts.push({ t, ...at(x, y, o), ground: false, gs, groundFt: ground, altFt: ground + agl, heightFt: agl, baroFt: ground + agl });
  for (let i = 0; i < way.length - 1; i++) {
    const [x1, y1, h1, kt = 150] = way[i];
    const [x2, y2, h2] = way[i + 1];
    const secs = Math.max(step / 1000, (Math.hypot(x2 - x1, y2 - y1) / kt) * 3600);
    const n = Math.max(1, Math.round((secs * 1000) / step));
    for (let j = 0; j < n; j++) {
      const u = j / n;
      push(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, h1 + (h2 - h1) * u, kt);
      t += step;
    }
  }
  const [x, y, h] = way[way.length - 1];
  push(x, y, h, 150);
  const end = pts[pts.length - 1];
  if (land) pts.push({ ...end, t: t + step, ground: true, gs: 0, heightFt: null });
  return { points: pts, origin: pts[0], landed: land ? end : null, zone: "America/Denver" };
}

/** A run in from the west, a low pass at (x, y), and out to the west. */
export function run(agl = 200, x = 0, y = 0, kt = 130) {
  return [[x - 20, y, 6000, 250], [x - 8, y, 3000, kt], [x - 4, y + 1, 1800, kt], [x - 1, y, agl, kt], [x + 1, y, agl, kt], [x + 2, y - 1, agl + 800, kt], [x - 2, y - 2, 2200, kt], [x - 10, y - 2, 5000, 250], [x - 20, y - 2, 6000]];
}

export function orbit(x, y, agl, laps = 3, r = 2, kt = 130) {
  const out = [];
  for (let i = 0; i < laps * 8; i++) {
    const a = (i / 8) * 2 * Math.PI;
    out.push([x + r * Math.cos(a), y + r * Math.sin(a), agl, kt]);
  }
  return out;
}

export function square(x, y, r, o = OPEN) {
  const c = [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(([dx, dy]) => { const p = at(x + dx, y + dy, o); return [p.lon, p.lat]; });
  return { type: "Polygon", coordinates: [c] };
}

export function fire(name, x = 0, y = 0, extra = {}, o = OPEN) {
  const p = at(x, y, o);
  return { id: name.toLowerCase(), t: T0 - DAY, op: "upsert", data: { n: name, irwin: name.toLowerCase(), la: p.lat, lo: p.lon, ac: 500, pc: 20, disc: T0 - 2 * DAY, ...extra } };
}

export function tfr({ band = "surface to 12000 feet MSL", type = "HAZARDS", authority = "14 CFR 91.137(a)(2)", reason = "Wildfire", begin = "", end = "Until further notice", r = 5, o = OPEN, id = "5/6914" } = {}) {
  return { id, t: T0 - DAY, op: "upsert", data: { notam: id, areas: [{ type: "Feature", geometry: square(0, 0, r, o), properties: { notam: id, type, authority, reason, begin, end, areas: [{ name: "Area A", altitude: band }] } }] } };
}

export function perimeter(name, x, y, r, t = T0 - DAY / 2, o = OPEN) {
  return { id: name.toLowerCase(), t, op: "upsert", data: { name, irwin: name.toLowerCase(), mappedAt: t, geometry: square(x, y, r, o) } };
}

/** Turn fixture points into recorded points. */
export function recorded(leg, hex) {
  return leg.points.map((p) => ({
    hex, t: p.t, lat: p.lat, lon: p.lon, gs: p.gs,
    alt_baro: p.ground ? "ground" : Math.round(p.altFt),
    alt_geom: p.ground ? null : Math.round(p.altFt + meanSeaLevel(p.lat, p.lon) * 3.280839895),
  }));
}
