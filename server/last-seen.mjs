/**
 * Last recorded place for each roster aircraft. Uses the recorder's in-memory
 * last point and slow stretch. Does not read history files.
 */
import { baseTakes, inRegion, NEAR_NM } from "../src/lib/place-rules.mjs";
import { aircraftZone, fieldOf, groundFlags, nearest, nearestAirport } from "./legs.mjs";
import { slowRunPoints } from "./slow-run.mjs";

const DAY_MS = 30 * 86400000;
const DEFAULTS = { parkNearNm: 1.6, parkMaxKt: 40, parkMinMs: 120000, unseenLandNearNm: 5, unseenLandAboveFt: 2500 };

function rulesOf(settings) {
  const rules = { ...DEFAULTS };
  for (const name of Object.keys(DEFAULTS)) if (settings && settings[name] != null) rules[name] = settings[name];
  return rules;
}

export function newerPoint(saved, observed) {
  if (!saved) return observed || null;
  if (!observed) return saved;
  return observed.t >= saved.t ? observed : saved;
}

function onGround(point, run, bases, rules) {
  if (point.alt_baro === "ground") return true;
  const points = slowRunPoints(run, point);
  return groundFlags(points, rules, bases)[points.length - 1];
}

function fieldElevation(field, elevationAt) {
  if (typeof field.el === "number" && Number.isFinite(field.el)) return field.el;
  if (!elevationAt) return null;
  try {
    const el = elevationAt(field.la, field.lo);
    return typeof el === "number" && Number.isFinite(el) ? el : null;
  } catch {
    return null;
  }
}

function lowOver(point, hit, rules, elevationAt) {
  if (!hit || hit.d > rules.unseenLandNearNm || typeof point.alt_baro !== "number") return false;
  const el = fieldElevation(hit.item, elevationAt);
  return el != null && point.alt_baro - el < rules.unseenLandAboveFt;
}

function nearCode(hit) {
  return hit && hit.d <= NEAR_NM ? hit.item.c : null;
}

function placeStatus(point, base, airport, bases, rules, extra) {
  if (onGround(point, extra.run, bases, rules)) {
    const field = fieldOf(point, rules, bases);
    if (field) return { place: "parked", code: field.code, base: field.kind === "base" };
    return { place: "parked off airport", code: nearCode(base) || nearCode(airport), base: false };
  }
  const guess = base && !baseTakes(base.item, extra.ship) ? nearest(point.lat, point.lon, bases.filter((b) => baseTakes(b, extra.ship))) : base;
  if (guess && guess.item.el != null && lowOver(point, guess, rules, null)) {
    return { place: "likely landed", code: guess.item.c, base: true };
  }
  const same = airport && airport.d <= rules.unseenLandNearNm ? bases.find((b) => b.c === airport.item.c) : null;
  if ((!same || baseTakes(same, extra.ship)) && lowOver(point, airport, rules, extra.elevationAt)) {
    return { place: "likely landed", code: airport.item.c, base: !!same };
  }
  const nearer = airport && (!base || airport.d < base.d) ? airport : base;
  return { place: "lost in the air", code: nearCode(nearer), base: false };
}

export function classifyLastPoint(point, bases, settings, now, extra = {}) {
  if (!point || point.lat == null || point.lon == null || !Number.isFinite(point.t)) {
    return { status: "never recorded", place: null, code: null, base: false, t: null, lat: null, lon: null, alt: null, zone: null, region: null };
  }
  const near = nearest(point.lat, point.lon, bases);
  const airport = nearestAirport(point.lat, point.lon);
  const found = placeStatus(point, near, airport, bases, rulesOf(settings), extra);
  const stale = now - point.t > DAY_MS;
  return {
    status: stale ? "not seen in 30 days" : found.place,
    place: found.place,
    code: found.code,
    base: found.base,
    t: point.t,
    lat: point.lat,
    lon: point.lon,
    alt: point.alt_baro == null ? null : point.alt_baro,
    zone: aircraftZone(point.lat, point.lon, near, airport),
    region: near && inRegion(near.d) ? near.item.g || null : null,
  };
}

export function lastSeenRows(fleet, bases, pointsByHex, settings, now, extra = {}) {
  const rows = [];
  for (const tail of fleet || []) {
    const hex = String(tail.h || "").toLowerCase();
    const point = hex && pointsByHex ? pointsByHex.get(hex) || null : null;
    const run = extra.slowRuns && hex ? extra.slowRuns.get(hex) : null;
    const seen = classifyLastPoint(point, bases || [], settings, now, { run, elevationAt: extra.elevationAt, ship: tail });
    rows.push({ id: tail.id, hex: hex || null, ...seen });
  }
  return rows;
}
