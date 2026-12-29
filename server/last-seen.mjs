/**
 * Last recorded place for each roster aircraft. Uses the recorder's in-memory
 * last point and slow stretch. Does not read history files.
 */
import { tzFor } from "../src/lib/tz-shared.mjs";
import { fieldOf, groundFlags, nearest, nearestAirport } from "./legs.mjs";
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

function placeStatus(point, base, bases, rules, extra) {
  if (onGround(point, extra.run, bases, rules)) {
    const field = fieldOf(point, rules, bases);
    if (field) return { place: "parked", code: field.code, base: field.kind === "base" };
    return { place: "parked off airport", code: base ? base.item.c : null, base: false };
  }
  if (base && base.item.el != null && lowOver(point, base, rules, null)) {
    return { place: "likely landed", code: base.item.c, base: true };
  }
  const airport = nearestAirport(point.lat, point.lon);
  if (lowOver(point, airport, rules, extra.elevationAt)) {
    const same = bases.find((b) => b.c === airport.item.c);
    return { place: "likely landed", code: airport.item.c, base: !!same };
  }
  const nearer = airport && (!base || airport.d < base.d) ? airport : base;
  return { place: "lost in the air", code: nearer ? nearer.item.c : null, base: false };
}

export function classifyLastPoint(point, bases, settings, now, extra = {}) {
  if (!point || point.lat == null || point.lon == null || !Number.isFinite(point.t)) {
    return { status: "never recorded", place: null, code: null, base: false, t: null, lat: null, lon: null, alt: null, zone: null };
  }
  const near = nearest(point.lat, point.lon, bases);
  const found = placeStatus(point, near, bases, rulesOf(settings), extra);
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
    zone: tzFor(point.lat, point.lon, near ? near.item.c : null),
  };
}

export function lastSeenRows(fleet, bases, pointsByHex, settings, now, extra = {}) {
  const rows = [];
  for (const tail of fleet || []) {
    const hex = String(tail.h || "").toLowerCase();
    const point = hex && pointsByHex ? pointsByHex.get(hex) || null : null;
    const run = extra.slowRuns && hex ? extra.slowRuns.get(hex) : null;
    const seen = classifyLastPoint(point, bases || [], settings, now, { run, elevationAt: extra.elevationAt });
    rows.push({ id: tail.id, hex: hex || null, ...seen });
  }
  return rows;
}
