/**
 * Last recorded place for each roster aircraft. Uses the recorder's in-memory
 * last point. Does not read history files.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tzFor } from "../src/lib/tz-shared.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const AIRPORTS = JSON.parse(readFileSync(join(ROOT, "src/data/airports.json"), "utf8"));
const DAY_MS = 30 * 86400000;

function rad(d) {
  return (d * Math.PI) / 180;
}

function distNM(a1, o1, a2, o2) {
  const p1 = rad(a1);
  const p2 = rad(a2);
  const h = Math.sin(rad(a2 - a1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(o2 - o1) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function nearest(lat, lon, rows) {
  let best = null;
  for (const row of rows) {
    if (row == null || row.la == null || row.lo == null) continue;
    const d = distNM(lat, lon, row.la, row.lo);
    if (!best || d < best.d) best = { item: row, d };
  }
  return best;
}

function setting(settings, name, fallback) {
  return settings && settings[name] != null ? settings[name] : fallback;
}

export function newerPoint(saved, observed) {
  if (!saved) return observed || null;
  if (!observed) return saved;
  return observed.t >= saved.t ? observed : saved;
}

function placeStatus(point, bases, settings) {
  const parkNear = setting(settings, "parkNearNm", 1.6);
  const landNear = setting(settings, "unseenLandNearNm", 5);
  const landAbove = setting(settings, "unseenLandAboveFt", 2500);
  const base = nearest(point.lat, point.lon, bases);
  const ground = point.alt_baro === "ground";
  if (ground) {
    if (base && base.d <= parkNear) return { place: "parked", code: base.item.c, base: true };
    const airport = nearest(point.lat, point.lon, AIRPORTS);
    if (airport && airport.d <= parkNear) return { place: "parked", code: airport.item.c, base: false };
    return { place: "parked off airport", code: base ? base.item.c : null, base: false };
  }
  const alt = typeof point.alt_baro === "number" ? point.alt_baro : null;
  if (base && base.d <= landNear && base.item.el != null && alt != null && alt - base.item.el < landAbove) {
    return { place: "likely landed", code: base.item.c, base: true };
  }
  if (base && (!nearestAirportFarther(point, base))) {
    return { place: "lost in the air", code: base.item.c, base: false };
  }
  const airport = nearest(point.lat, point.lon, AIRPORTS);
  if (airport) return { place: "lost in the air", code: airport.item.c, base: false };
  return { place: "lost in the air", code: base ? base.item.c : null, base: false };
}

function nearestAirportFarther(point, base) {
  const airport = nearest(point.lat, point.lon, AIRPORTS);
  return !!(airport && airport.d < base.d);
}

export function classifyLastPoint(point, bases, settings, now) {
  if (!point || point.lat == null || point.lon == null || !Number.isFinite(point.t)) {
    return { status: "never recorded", place: null, code: null, base: false, t: null, lat: null, lon: null, alt: null, zone: null };
  }
  const found = placeStatus(point, bases, settings);
  const stale = now - point.t > DAY_MS;
  const near = nearest(point.lat, point.lon, bases);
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

export function lastSeenRows(fleet, bases, pointsByHex, settings, now) {
  const rows = [];
  for (const tail of fleet || []) {
    const hex = String(tail.h || "").toLowerCase();
    const point = hex && pointsByHex ? pointsByHex.get(hex) || null : null;
    const seen = classifyLastPoint(point, bases || [], settings, now);
    rows.push({ id: tail.id, hex: hex || null, ...seen });
  }
  return rows;
}
