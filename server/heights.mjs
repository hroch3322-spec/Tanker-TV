import { meanSeaLevel } from "egm96-universal";

const M_TO_FT = 3.280839895;

export function ellipsoidAltitudeFt(point) {
  if (point == null || point.alt_geom == null || !Number.isFinite(Number(point.alt_geom))) return null;
  const geoidM = meanSeaLevel(point.lat, point.lon);
  if (!Number.isFinite(geoidM)) return null;
  return Number(point.alt_geom) - geoidM * M_TO_FT;
}

export function fillAltitudes(points) {
  const raw = points.map((point) => ellipsoidAltitudeFt(point));
  return points.map((point, index) => {
    if (raw[index] != null) return raw[index];
    if (point.alt_baro == null || point.alt_baro === "ground" || !Number.isFinite(Number(point.alt_baro))) return null;
    let best = null;
    for (let i = 0; i < points.length; i++) {
      if (i === index || raw[i] == null) continue;
      const other = points[i];
      if (other.alt_baro == null || other.alt_baro === "ground" || !Number.isFinite(Number(other.alt_baro))) continue;
      const dt = Math.abs(other.t - point.t);
      if (dt > 5 * 60000) continue;
      if (!best || dt < best.dt) best = { dt, diff: raw[i] - Number(other.alt_baro) };
    }
    if (!best) return null;
    return Number(point.alt_baro) + best.diff;
  });
}

export function round50(value) {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value / 50) * 50;
}

export function heightAboveGround(altFt, groundFt, onGround) {
  if (onGround) return null;
  if (altFt == null || groundFt == null) return null;
  const height = altFt - groundFt;
  if (height < -150) return null;
  if (height < 0) return 0;
  return height;
}

export function trackColor(point) {
  if (!point || point.ground) return "#000000";
  if (point.heightFt == null) return "#888888";
  if (point.heightFt < 500) return "#E6007A";
  if (point.heightFt <= 1500) return "#E69F00";
  return "#0072B2";
}

export function segmentStyle(a, b) {
  const gap = b.t - a.t > 30000;
  if (gap) return { color: "#888888", dashed: true, weight: 2 };
  if (a.ground || b.ground) return { color: "#000000", dashed: false, weight: 4 };
  return { color: trackColor(a), dashed: false, weight: 4 };
}
