/**
 * The trailing stretch of slow points for one aircraft, kept in memory so
 * /api/last-seen can apply the leg rules' ground test without reading history.
 * Points that sit close together are folded into the first and last of them.
 */
import { distNM, slowSpeed } from "./legs.mjs";

const SAME_SPOT_NM = 0.05;
const MAX_SPOTS = 30;

function slim(p) {
  return { t: p.t, lat: p.lat, lon: p.lon, gs: p.gs, alt_baro: p.alt_baro };
}

/** Add one newer point. Returns the new run, or null when the point is not slow. */
export function extendSlowRun(run, point, settings) {
  if (!point || !slowSpeed(point, settings)) return null;
  const p = slim(point);
  if (!run || !run.length) return [[p, p]];
  const spot = run[run.length - 1];
  if (p.t < spot[1].t) return run;
  if (distNM(spot[0].lat, spot[0].lon, p.lat, p.lon) <= SAME_SPOT_NM) {
    spot[1] = p;
    return run;
  }
  run.push([p, p]);
  if (run.length > MAX_SPOTS) {
    // Fold the two oldest spots together and keep the earliest time.
    const [old] = run.splice(0, 1);
    run[0] = [old[0], run[0][1]];
  }
  return run;
}

/** Index where the trailing slow stretch of a sorted list begins. */
export function slowRunStart(points, settings) {
  let i = points.length;
  while (i > 0 && slowSpeed(points[i - 1], settings)) i -= 1;
  return i;
}

export function slowRunFrom(points, settings, run = null) {
  let out = run;
  for (let i = slowRunStart(points, settings); i < points.length; i++) out = extendSlowRun(out, points[i], settings);
  return out;
}

export function slowRunPoints(run, last) {
  if (!run || !run.length) return [last];
  const out = [];
  for (const [a, b] of run) {
    if (a.t < last.t) out.push(a);
    if (b.t > a.t && b.t < last.t) out.push(b);
  }
  out.push(last);
  return out;
}
