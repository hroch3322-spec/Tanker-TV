import { airportAt, nearestAirport } from "./airports";
import { farPlace, inHawaii, isFar, NEAR_NM } from "./place-rules.mjs";
import { distNM, nearest } from "./geo";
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
  landed?: boolean;
};

export type HistoryLimits = {
  baseNearNm: number;
  airportNearNm: number;
  airborneNowMs: number;
  legGapMs: number;
  parkNearNm?: number;
  parkMaxKt?: number;
  parkMinMs?: number;
  takeoffNearNm?: number;
  takeoffMaxKt?: number;
};

export type PlaceBase = { c: string; n: string; la: number; lo: number };

function isGround(point: HistoryPoint) {
  return point.alt_baro === "ground";
}

function nearField(point: HistoryPoint, bases: PlaceBase[], nearNm: number) {
  const base = nearest(point.lat, point.lon, bases, (b) => b.la, (b) => b.lo);
  if (base && base.d <= nearNm) return true;
  return !!airportAt(point.lat, point.lon, nearNm);
}

function slowNear(point: HistoryPoint, bases: PlaceBase[], limits: HistoryLimits) {
  const speed = typeof point.gs === "number" ? point.gs : null;
  if (speed == null || speed >= (limits.parkMaxKt ?? 40)) return false;
  return nearField(point, bases, limits.parkNearNm ?? 1.6);
}

function groundFlags(points: HistoryPoint[], bases: PlaceBase[], limits: HistoryLimits) {
  const ground = points.map((point) => isGround(point));
  const minMs = limits.parkMinMs ?? 120000;
  let i = 0;
  while (i < points.length) {
    if (!slowNear(points[i], bases, limits)) {
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < points.length && slowNear(points[j + 1], bases, limits)) j += 1;
    if (points[j].t - points[i].t >= minMs) {
      for (let k = i; k <= j; k++) ground[k] = true;
    }
    i = j + 1;
  }
  return ground;
}

function usableOrigin(lastGnd: HistoryPoint | null, firstAir: HistoryPoint, limits: HistoryLimits) {
  if (!lastGnd) return null;
  const dist = distNM(lastGnd.lat, lastGnd.lon, firstAir.lat, firstAir.lon);
  if (dist <= (limits.takeoffNearNm ?? 10)) return lastGnd;
  const gap = firstAir.t - lastGnd.t;
  const hours = Math.max(0, gap) / 3600000;
  const possible = dist <= (limits.takeoffMaxKt ?? 450) * hours;
  if (gap <= limits.legGapMs && possible) return lastGnd;
  return null;
}

export function buildHistoryLegs(points: HistoryPoint[], limits: HistoryLimits, bases: PlaceBase[] = []): HistoryLeg[] {
  const pts = points.filter((p) => p && Number.isFinite(p.t) && p.lat != null && p.lon != null).slice().sort((a, b) => a.t - b.t);
  const ground = groundFlags(pts, bases, limits);
  const legs: HistoryLeg[] = [];
  let cur: HistoryLeg | null = null;
  let lastGnd: HistoryPoint | null = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const gnd = ground[i];
    if (cur && p.t - cur.last.t > limits.legGapMs) {
      cur.end = cur.last;
      cur.gap = true;
      legs.push(cur);
      cur = null;
    }
    if (!cur) {
      if (!gnd) cur = { start: p, origin: usableOrigin(lastGnd, p, limits), pts: [p], last: p, end: p };
    } else {
      cur.pts.push(p);
      cur.last = p;
      if (gnd) {
        cur.end = p;
        cur.landed = true;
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

export function shownDurationMs(ms: number) {
  return Math.max(0, Math.round(ms / 60000)) * 60000;
}

export function dayTotalMs(legs: HistoryLeg[]) {
  return legs.reduce((sum, leg) => sum + shownDurationMs(leg.end.t - leg.start.t), 0);
}

export function shouldReloadDay(dayKey: string, todayKey: string, alreadyLoaded: boolean) {
  return dayKey === todayKey || !alreadyLoaded;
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

function farPoint(point: HistoryPoint, bases: PlaceBase[]) {
  const near = nearest(point.lat, point.lon, bases, (b) => b.la, (b) => b.lo);
  if (near && near.d <= NEAR_NM) return false;
  return isFar(near?.d, nearestAirport(point.lat, point.lon, undefined, NEAR_NM)?.d);
}

export function startZone(point: HistoryPoint, bases: PlaceBase[]) {
  const near = nearest(point.lat, point.lon, bases, (b) => b.la, (b) => b.lo);
  if (farPoint(point, bases)) return "UTC";
  if (inHawaii(point.lat, point.lon) && !(near && near.d <= NEAR_NM)) return "Pacific/Honolulu";
  return tzFor(point.lat, point.lon, near && near.d <= 30 ? near.item.c : null);
}

export function placeName(point: HistoryPoint | null, bases: PlaceBase[], limits: HistoryLimits) {
  if (!point) return "already airborne";
  const base = nearest(point.lat, point.lon, bases, (b) => b.la, (b) => b.lo);
  if (base && base.d <= limits.baseNearNm) return base.item.c;
  const airport = airportAt(point.lat, point.lon, limits.airportNearNm);
  if (airport) return airport;
  const closest = nearestAirport(point.lat, point.lon, undefined, NEAR_NM);
  if (closest) return "near " + closest.item.c;
  if (base && base.d <= NEAR_NM) return "near " + base.item.c;
  return farPlace(point.lat, point.lon);
}

export function legEndLabel(leg: HistoryLeg, bases: PlaceBase[], limits: HistoryLimits, nowMs: number, lastSeenMs: number | null) {
  if (leg.gap) return "signal lost";
  if (leg.open) {
    const recent = lastSeenMs != null && nowMs - lastSeenMs <= limits.airborneNowMs;
    return recent ? "airborne now" : "signal lost";
  }
  if (!leg.landed && leg.end.alt_baro !== "ground") return "signal lost";
  return placeName(leg.end, bases, limits);
}

export function legLine(leg: HistoryLeg, bases: PlaceBase[], limits: HistoryLimits, nowMs: number, lastSeenMs: number | null) {
  const farStart = farPoint(leg.origin || leg.start, bases);
  const farEnd = farPoint(leg.end, bases);
  const zone = farStart || farEnd ? "UTC" : startZone(leg.origin || leg.start, bases);
  const from = leg.origin ? placeName(leg.origin, bases, limits) : "already airborne" + (farStart ? " at " + farPlace(leg.start.lat, leg.start.lon) : "");
  let to = legEndLabel(leg, bases, limits, nowMs, lastSeenMs);
  if (farEnd && (to === "signal lost" || to === "airborne now")) to += " at " + farPlace(leg.end.lat, leg.end.lon);
  const gap = leg.gap ? " · signal gap" : "";
  return `${clockAt(leg.start.t, zone)} to ${clockAt(leg.end.t, zone)} ${zoneShort(leg.start.t, zone)} · ${from} to ${to} · ${durationLabel(leg.end.t - leg.start.t)}${gap}`;
}

export function daySummary(day: { legs?: number; groundMoves?: number; possibleMoves?: number; minutes?: number }) {
  const bits: string[] = [];
  if (day.legs) bits.push(day.legs + (day.legs === 1 ? " leg" : " legs"));
  if (day.groundMoves) bits.push(day.groundMoves + (day.groundMoves === 1 ? " ground move" : " ground moves"));
  if (!bits.length && day.possibleMoves) bits.push(day.possibleMoves + (day.possibleMoves === 1 ? " possible move" : " possible moves"));
  let text = bits.join(", ");
  if (day.minutes) {
    const h = Math.floor(day.minutes / 60);
    const m = day.minutes % 60;
    text += (text ? " · " : "") + (h ? h + "h" + String(m).padStart(2, "0") : m + " min");
  }
  return text;
}

export function histItemLine(item: Record<string, unknown>) {
  if (item.kind === "leg") {
    const aboutStart = item.aboutStart ? "about " : "";
    const aboutEnd = item.aboutEnd ? "about " : "";
    const mark = item.takeoffNotSeen ? " · takeoff not seen" : item.landingNotSeen ? " · landing not seen" : item.gap ? " · signal gap" : "";
    const mins = Number(item.minutes) || 0;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const minuteText = h ? h + "h" + String(m).padStart(2, "0") : m + " min";
    const first = `${aboutStart}${item.startClock} to ${aboutEnd}${item.endClock} ${item.zoneShort} · ${item.from} to ${item.to} · ${minuteText}${mark}`;
    if (item.dayCross && item.altStartClock && item.altEndClock && item.altZoneShort) {
      return `${first}\n${aboutStart}${item.altStartClock} to ${aboutEnd}${item.altEndClock} ${item.altZoneShort}`;
    }
    return first;
  }
  if (item.kind === "unseen") {
    const first = `Leg not seen · ${item.from} to ${item.to} · between ${item.startClock} and ${item.endClock} ${item.zoneShort}`;
    if (item.dayCross && item.altStartClock && item.altEndClock && item.altZoneShort) {
      return `${first}\nbetween ${item.altStartClock} and ${item.altEndClock} ${item.altZoneShort}`;
    }
    return first;
  }
  return "";
}

export function emptyDayMessage(opts: {
  dayKey: string;
  firstRecorded: number | null;
  recordingStarted?: string | null;
  pointsThatDay: number;
}) {
  if (!opts.recordingStarted || opts.dayKey < opts.recordingStarted) return "Not recorded yet";
  if (opts.pointsThatDay > 0) return "No movement recorded";
  return "No signal that day";
}

