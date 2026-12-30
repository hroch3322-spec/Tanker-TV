/** Sun position by the NOAA Solar Calculator method (Meeus). Shared by the lists and the map. */

export const RAD = Math.PI / 180;
/** Sun altitude at official sunrise and sunset, and at civil twilight. */
export const SUNSET_ALT = -0.833;
export const CIVIL_ALT = -6;

export const wrap180 = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;

/** Declination in degrees and equation of time in minutes. */
export function sunPosition(ms: number): { decl: number; eqt: number } {
  const t = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
  const L0 = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const m = M * RAD;
  const C = Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * m) * (0.019993 - 0.000101 * t) + Math.sin(3 * m) * 0.000289;
  const om = (125.04 - 1934.136 * t) * RAD;
  const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(om)) * RAD;
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = (eps0 + 0.00256 * Math.cos(om)) * RAD;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda)) / RAD;
  const y = Math.tan(eps / 2) ** 2, l = L0 * RAD;
  const E = y * Math.sin(2 * l) - 2 * e * Math.sin(m) + 4 * e * y * Math.sin(m) * Math.cos(2 * l) - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * m);
  return { decl, eqt: (4 * E) / RAD };
}

const utcMinutes = (ms: number) => (((ms % 86400000) + 86400000) % 86400000) / 60000;

/** Point with the sun overhead. */
export function subsolar(ms: number): { lat: number; lon: number } {
  const { decl, eqt } = sunPosition(ms);
  return { lat: decl, lon: wrap180(-(utcMinutes(ms) - 720 + eqt) / 4) };
}

/** Hour angle in degrees at which the sun is at `alt`, or null if it never gets there. */
export function hourAngle(lat: number, decl: number, alt: number): number | null {
  const c = (Math.sin(alt * RAD) - Math.sin(lat * RAD) * Math.sin(decl * RAD)) / (Math.cos(lat * RAD) * Math.cos(decl * RAD));
  return c > 1 || c < -1 ? null : Math.acos(c) / RAD;
}

/** Solar noon nearest to `near`. */
export function solarNoon(lon: number, near: number): number {
  let t = near;
  for (let i = 0; i < 3; i++) t += (wrap180(subsolar(t).lon - lon) * 4) * 60000;
  return t;
}

/** Time the sun crosses `alt` around the given solar noon, refined at the event itself. */
export function sunEvent(lat: number, lon: number, noon: number, alt: number, rising: boolean): number | null {
  const sign = rising ? -1 : 1;
  let ha = hourAngle(lat, subsolar(noon).lat, alt);
  if (ha == null) return null;
  let t = noon + sign * ha * 240000;
  for (let i = 0; i < 8; i++) {
    const s = subsolar(t);
    ha = hourAngle(lat, s.lat, alt);
    if (ha == null) return null;
    const step = wrap180(sign * ha - wrap180(lon - s.lon)) * 240000;
    t += step;
    if (Math.abs(step) < 200) break;
  }
  return t;
}
