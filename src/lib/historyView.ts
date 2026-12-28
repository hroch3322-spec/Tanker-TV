import { airportAt, AIRPORTS } from "./airports";
import { nearest } from "./geo";
import { tzFor } from "./tz";

export type HistoryPoint = {
  t: number;
  lat: number;
  lon: number;
  alt_baro?: unknown;
  gs?: unknown;
};

export type HistoryLeg = {
  start: HistoryPoint;
  origin: HistoryPoint | null;
  pts: HistoryPoint[];
  last: HistoryPoint;
  end: HistoryPoint;
  gap?: boolean;
  open?: boolean;
};

export type HistoryLimits = {
  baseNearNm: number;
  airportNearNm: number;
  airborneNowMs: number;
  legGapMs: number;
};

export type PlaceBase = { c: string; n: string; la: number; lo: number };

function isGround(point: HistoryPoint) {
  return point.alt_baro === "ground";
}

export function buildHistoryLegs(points: HistoryPoint[], limits: HistoryLimits): HistoryLeg[] {
  const pts = points.filter((p) => p && Number.isFinite(p.t) && p.lat != null && p.lon != null).slice().sort((a, b) => a.t - b.t);
  const legs: HistoryLeg[] = [];
  let cur: HistoryLeg | null = null;
  let lastGnd: HistoryPoint | null = null;
  for (const p of pts) {
    const gnd = isGround(p);
    if (cur && p.t - cur.last.t > limits.legGapMs) {
      cur.end = cur.last;
      cur.gap = true;
      legs.push(cur);
      cur = null;
    }
    if (!cur) {
      if (!gnd) cur = { start: p, origin: lastGnd, pts: [p], last: p, end: p };
    } else {
      cur.pts.push(p);
      cur.last = p;
      if (gnd) {
        cur.end = p;
        legs.push(cur);
        cur = null;
      }
    }
    if (gnd) lastGnd = p;
  }
  if (cur) {
    cur.end = cur.last;
    cur.open = true;
    legs.push(cur);
  }
  return legs;
}

export function localDayKey(ms: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

export function dayLabel(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const when = new Date(Date.UTC(y, m - 1, d, 12));
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(when);
}

export function zoneShort(ms: number, timeZone: string) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short", hour: "numeric" })
    .formatToParts(new Date(ms))
    .find((p) => p.type === "timeZoneName");
  return part?.value || timeZone;
}

export function clockAt(ms: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(ms));
}

export function durationLabel(ms: number) {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? h + "h" + String(m).padStart(2, "0") : m + " min";
}

export function startZone(point: HistoryPoint, bases: PlaceBase[]) {
  const near = nearest(point.lat, point.lon, bases, (b) => b.la, (b) => b.lo);
  return tzFor(point.lat, point.lon, near && near.d <= 30 ? near.item.c : null);
}

export function placeName(point: HistoryPoint | null, bases: PlaceBase[], limits: HistoryLimits) {
  if (!point) return "already airborne";
  const base = nearest(point.lat, point.lon, bases, (b) => b.la, (b) => b.lo);
  if (base && base.d <= limits.baseNearNm) return base.item.c;
  const airport = airportAt(point.lat, point.lon, limits.airportNearNm);
  if (airport) return airport;
  const closest = nearest(point.lat, point.lon, AIRPORTS, (a) => a.la, (a) => a.lo);
  if (closest) return "near " + closest.item.c;
  return "near " + point.lat.toFixed(2) + ", " + point.lon.toFixed(2);
}

export function legEndLabel(leg: HistoryLeg, bases: PlaceBase[], limits: HistoryLimits, nowMs: number, lastSeenMs: number | null) {
  if (leg.gap) return "signal lost";
  if (leg.open) {
    const recent = lastSeenMs != null && nowMs - lastSeenMs <= limits.airborneNowMs;
    return recent ? "airborne now" : "signal lost";
  }
  if (leg.end.alt_baro !== "ground") return "signal lost";
  return placeName(leg.end, bases, limits);
}

export function legLine(leg: HistoryLeg, bases: PlaceBase[], limits: HistoryLimits, nowMs: number, lastSeenMs: number | null) {
  const zone = startZone(leg.origin || leg.start, bases);
  const start = leg.origin || leg.start;
  const from = leg.origin ? placeName(leg.origin, bases, limits) : "already airborne";
  const to = legEndLabel(leg, bases, limits, nowMs, lastSeenMs);
  const gap = leg.gap ? " · signal gap" : "";
  return `${clockAt(leg.start.t, zone)} to ${clockAt(leg.end.t, zone)} ${zoneShort(leg.start.t, zone)} · ${from} to ${to} · ${durationLabel(leg.end.t - leg.start.t)}${gap}`;
}

export function emptyDayMessage(opts: {
  dayKey: string;
  firstRecorded: number | null;
  recordingStarted?: string | null;
  pointsThatDay: number;
}) {
  if (!opts.recordingStarted || opts.dayKey < opts.recordingStarted) return "Not recorded yet";
  if (opts.pointsThatDay > 0) return "No legs recorded";
  return "No signal that day";
}

