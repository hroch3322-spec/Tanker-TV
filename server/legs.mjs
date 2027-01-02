/**
 * Leg and ground-move rules. The page displays these results and does not recompute them.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tzFor as sharedTz } from "../src/lib/tz-shared.mjs";
import { baseTakes, farPlace, inHawaii, isFar, NEAR_NM } from "../src/lib/place-rules.mjs";
import { callSignOnDay } from "../src/lib/crews.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let BASES = JSON.parse(readFileSync(join(ROOT, "src/data/bases.json"), "utf8"));

let FLEET = new Map();
let ASSIGNS = [];
export function setLegBases(bases) {
  if (Array.isArray(bases)) BASES = bases;
}
export function setLegFleet(fleet) {
  if (Array.isArray(fleet)) FLEET = new Map(fleet.filter((f) => f.h).map((f) => [String(f.h).toLowerCase(), f]));
}
export function setLegAssigns(assigns) {
  ASSIGNS = Array.isArray(assigns) ? assigns : [];
}
export function shipOnDay(hex, when, point) {
  const ship = FLEET.get(String(hex || "").toLowerCase()) || null;
  if (!ship) return null;
  let day = "";
  if (when) {
    const ms = when < 1e12 ? when * 1000 : when;
    const spot = point && point.lat != null ? point : null;
    const base = spot ? nearest(spot.lat, spot.lon, BASES) : null;
    const zone = spot ? aircraftZone(spot.lat, spot.lon, base, null) : "UTC";
    day = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  }
  const leadPlane = ship.k === "lead" && ship.role !== "hlco";
  const fallback = leadPlane && (ship.loose || !ship.pilotId) ? (ship.r || ship.aircraftId || ship.id || "") : (ship.id || "");
  const whenMs = when ? (when < 1e12 ? when * 1000 : when) : null;
  const cs = day ? callSignOnDay(ASSIGNS, hex, day, fallback, whenMs) : fallback;
  if (!cs) return { ...ship, id: fallback || ship.id };
  return { ...ship, id: cs };
}
const AIRPORTS = JSON.parse(readFileSync(join(ROOT, "src/data/airports.json"), "utf8"));

const NACP_M = [18520, 18520, 7408, 3704, 1852, 926, 555.6, 185.2, 92.6, 30, 10, 3];
const NIC_M = [37040, 37040, 14816, 7408, 3704, 1852, 1111.2, 370.4, 185.2, 75, 25, 7.5];

function rad(d) {
  return (d * Math.PI) / 180;
}
export function distNM(a1, o1, a2, o2) {
  const p1 = rad(a1);
  const p2 = rad(a2);
  const h = Math.sin(rad(a2 - a1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(o2 - o1) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function distFt(a, b, feetPerNm) {
  return distNM(a.lat, a.lon, b.lat, b.lon) * feetPerNm;
}
export function nearest(lat, lon, rows) {
  let best = null;
  for (const row of rows) {
    // One degree of latitude is about 60 NM, so far rows cannot win.
    if (best && Math.abs(row.la - lat) * 59 > best.d) continue;
    const d = distNM(lat, lon, row.la, row.lo);
    if (!best || d < best.d) best = { item: row, d };
  }
  return best;
}
/** Zone for an aircraft position. Far from any U.S. field it is UTC. */
export function aircraftZone(lat, lon, base, airport) {
  if (isFar(base ? base.d : null, airport ? airport.d : null)) return "UTC";
  if (inHawaii(lat, lon) && !(base && base.d <= NEAR_NM)) return "Pacific/Honolulu";
  return sharedTz(lat, lon, base ? base.item.c : null);
}
export function farFromFields(point) {
  const base = nearest(point.lat, point.lon, BASES);
  if (base && base.d <= NEAR_NM) return false;
  const airport = nearest(point.lat, point.lon, AIRPORTS);
  return isFar(base ? base.d : null, airport ? airport.d : null);
}
function tzFor(lat, lon) {
  const base = nearest(lat, lon, BASES);
  const airport = base && base.d <= NEAR_NM ? null : nearest(lat, lon, AIRPORTS);
  return aircraftZone(lat, lon, base, airport);
}

export function zoneForPoint(lat, lon) {
  return tzFor(lat, lon);
}
const formats = new Map();
function fmt(locale, opts) {
  const key = locale + JSON.stringify(opts);
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(locale, opts));
  return formats.get(key);
}
function dayKey(ms, zone) {
  return fmt("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
function clockParts(ms, zone) {
  const parts = fmt("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  return { hour, minute, text: fmt("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date(ms)) };
}
function zoneShort(ms, zone) {
  if (zone === "UTC") return "UTC";
  return fmt("en-US", { timeZone: zone, timeZoneName: "short", hour: "numeric" })
    .formatToParts(new Date(ms))
    .find((p) => p.type === "timeZoneName")?.value || zone;
}
function clockMinutes(start, end, zone) {
  const a = clockParts(start, zone);
  const b = clockParts(end, zone);
  let mins = b.hour * 60 + b.minute - (a.hour * 60 + a.minute);
  if (mins < 0) mins += 24 * 60;
  return mins;
}

function placeName(point, settings) {
  if (!point) return "already airborne";
  const base = nearest(point.lat, point.lon, BASES);
  if (base && base.d <= settings.baseNearNm) return base.item.c;
  const airport = nearest(point.lat, point.lon, AIRPORTS);
  if (airport && airport.d <= settings.airportNearNm) return airport.item.c;
  if (airport && airport.d <= NEAR_NM) return "near " + airport.item.c;
  if (base && base.d <= NEAR_NM) return "near " + base.item.c;
  return farPlace(point.lat, point.lon);
}
export function legShip(hex) {
  return FLEET.get(String(hex || "").toLowerCase()) || null;
}
const GRID = new Map();
AIRPORTS.forEach((a, i) => {
  const k = Math.floor(a.la) + "," + Math.floor(a.lo);
  if (!GRID.has(k)) GRID.set(k, []);
  GRID.get(k).push(i);
});
/** Same answer as nearest() over all airports when one is within `limit`. */
function airportWithin(lat, lon, limit) {
  const dy = limit / 59, dx = dy / Math.cos(rad(Math.min(85, Math.abs(lat) + dy)));
  if (!(dx < 3) || Math.abs(lon) > 176) return nearest(lat, lon, AIRPORTS);
  let best = null, bi = Infinity;
  for (let y = Math.floor(lat - dy); y <= Math.floor(lat + dy); y++) for (let x = Math.floor(lon - dx); x <= Math.floor(lon + dx); x++) {
    for (const i of GRID.get(y + "," + x) || []) {
      const d = distNM(lat, lon, AIRPORTS[i].la, AIRPORTS[i].lo);
      if (d <= limit && (!best || d < best.d || (d === best.d && i < bi))) { best = { item: AIRPORTS[i], d }; bi = i; }
    }
  }
  return best;
}
export function fieldNear(lat, lon, limit) {
  const base = nearest(lat, lon, BASES);
  if (base && base.d <= limit) return base;
  const airport = airportWithin(lat, lon, limit);
  return airport && airport.d <= limit ? airport : null;
}
export function nearestAirport(lat, lon) {
  return nearest(lat, lon, AIRPORTS);
}
export function fieldOf(point, settings, bases = BASES) {
  const base = nearest(point.lat, point.lon, bases);
  if (base && base.d <= settings.parkNearNm) return { kind: "base", code: base.item.c, base: base.item, d: base.d };
  const airport = airportWithin(point.lat, point.lon, settings.parkNearNm);
  if (airport && airport.d <= settings.parkNearNm) return { kind: "airport", code: airport.item.c, d: airport.d };
  return null;
}
function errorFt(point) {
  if (point.nac_p != null && NACP_M[point.nac_p] != null) return NACP_M[point.nac_p] * 3.28084;
  if (point.nic != null && NIC_M[point.nic] != null) return NIC_M[point.nic] * 3.28084;
  if (point.rc != null && Number.isFinite(Number(point.rc))) return Number(point.rc) * 3.28084;
  return null;
}

function pointError(point) {
  return errorFt(point) || 0;
}

function reachFt(points, settings) {
  let reach = 0;
  for (const point of points) reach = Math.max(reach, distFt(points[0], point, settings.feetPerNm));
  return reach;
}

function whenClock(ms, zone, dated) {
  const clock = clockParts(ms, zone).text;
  if (!dated) return clock;
  const date = fmt("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric" }).format(new Date(ms));
  return date + " " + clock;
}

export function slowSpeed(point, settings) {
  return typeof point.gs === "number" && point.gs < settings.parkMaxKt;
}

export function groundFlags(points, settings, bases = BASES) {
  const ground = points.map((p) => p.alt_baro === "ground");
  let i = 0;
  while (i < points.length) {
    const slow = (p) => slowSpeed(p, settings) && fieldOf(p, settings, bases);
    if (!slow(points[i])) {
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < points.length && slow(points[j + 1])) j += 1;
    if (points[j].t - points[i].t >= settings.parkMinMs) {
      for (let k = i; k <= j; k++) ground[k] = true;
    }
    i = j + 1;
  }
  return ground;
}

function usableOrigin(lastGnd, firstAir, settings) {
  if (!lastGnd) return null;
  const dist = distNM(lastGnd.lat, lastGnd.lon, firstAir.lat, firstAir.lon);
  if (dist <= settings.takeoffNearNm) return lastGnd;
  const gap = firstAir.t - lastGnd.t;
  const possible = dist <= settings.takeoffMaxKt * (Math.max(0, gap) / 3600000);
  if (gap <= settings.legGapMs && possible) return lastGnd;
  return null;
}

function stillFor(points, i, ms, settings) {
  const start = points[i];
  let j = i;
  while (j + 1 < points.length && distFt(start, points[j + 1], settings.feetPerNm) < settings.possibleMoveFt) j += 1;
  return points[j].t - start.t >= ms;
}

function movingNow(point, settings) {
  if (typeof point.gs === "number") return point.gs >= settings.moveSpeedKt;
  return point.alt_baro !== "ground";
}

function stoppedNow(point, settings) {
  if (typeof point.gs === "number") return point.gs < settings.moveSpeedKt;
  return point.alt_baro === "ground";
}

function fieldCode(point, settings) {
  const field = fieldOf(point, settings);
  return field ? field.code : null;
}

function likelyLandedCode(point, settings) {
  if (!point || typeof point.alt_baro !== "number") return null;
  const base = nearest(point.lat, point.lon, BASES);
  if (base && base.d <= settings.unseenLandNearNm && base.item.el != null && point.alt_baro - base.item.el < settings.unseenLandAboveFt) return base.item.c;
  const airport = nearest(point.lat, point.lon, AIRPORTS);
  if (airport && airport.d <= settings.unseenLandNearNm && airport.item.el != null && point.alt_baro - airport.item.el < settings.unseenLandAboveFt) return airport.item.c;
  return null;
}

function taxiStartIndex(pts, ground, airIdx, settings) {
  let first = airIdx;
  for (let k = airIdx - 1; k >= 0; k--) {
    if (!ground[k]) break;
    if (pts[k + 1].t - pts[k].t >= settings.taxiSitMs) break;
    if (!movingNow(pts[k], settings) && stillFor(pts, k, settings.taxiSitMs, settings)) break;
    first = k;
  }
  for (let k = first; k < airIdx; k++) {
    if (movingNow(pts[k], settings)) return k;
    if (k > first && distFt(pts[k - 1], pts[k], settings.feetPerNm) >= settings.possibleMoveFt) return k;
  }
  return airIdx;
}

function stopIndex(pts, ground, i, settings) {
  if (!ground[i] || !stoppedNow(pts[i], settings)) return -1;
  return i;
}

function parkBegins(pts, i, settings) {
  return stillFor(pts, i, settings.taxiSitMs, settings);
}

export function buildDayItems(points, settings, hex, onLeg) {
  const pts = points.filter((p) => p && Number.isFinite(p.t) && p.lat != null && p.lon != null).slice().sort((a, b) => a.t - b.t || a.lat - b.lat);
  const ship = shipOnDay(hex || pts[0]?.hex, pts[0]?.t, pts[0]) || null;
  const reloadBases = BASES.filter((b) => baseTakes(b, ship));
  const ground = groundFlags(pts, settings);
  const legs = [];
  let cur = null;
  let lastGnd = null;
  const closeLeg = (leg, endPoint, extra = {}) => {
    leg.end = endPoint;
    Object.assign(leg, extra);
    legs.push(leg);
  };
  const beginLeg = (airIdx) => {
    const startIdx = taxiStartIndex(pts, ground, airIdx, settings);
    const start = pts[startIdx];
    const origin = usableOrigin(lastGnd, pts[airIdx], settings);
    const slice = pts.slice(startIdx, airIdx + 1);
    return {
      start,
      startIdx,
      origin,
      originCode: origin ? fieldCode(origin, settings) : fieldCode(start, settings),
      pts: slice,
      last: pts[airIdx],
      end: pts[airIdx],
      farNm: 0,
      landCode: null,
      landPoint: null,
      sawAir: true,
      aboutStart: startIdx === 0 && movingNow(start, settings) && ground[startIdx],
    };
  };
  const markFar = (leg, point) => {
    const from = leg.origin || leg.start;
    leg.farNm = Math.max(leg.farNm, distNM(from.lat, from.lon, point.lat, point.lon));
  };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (cur && p.t - cur.last.t >= settings.unseenLandGapMs) {
      const base = nearest(cur.last.lat, cur.last.lon, reloadBases);
      const next = pts[i];
      const low = base && base.item.el != null && typeof cur.last.alt_baro === "number" && cur.last.alt_baro - base.item.el < settings.unseenLandAboveFt;
      const near = base && base.d <= settings.unseenLandNearNm;
      const back = base && distNM(next.lat, next.lon, base.item.la, base.item.lo) <= settings.unseenLandNextNm;
      const gap = p.t - cur.last.t;
      if (near && low && back && gap >= settings.unseenLandGapMs && gap <= settings.legGapMs) {
        closeLeg(cur, cur.last, { landingNotSeen: true, aboutEnd: true, reloadBase: base.item.c });
        cur = { start: next, startIdx: i, origin: { lat: base.item.la, lon: base.item.lo }, originCode: base.item.c, pts: [next], last: next, end: next, landingNotSeen: true, takeoffNotSeen: true, aboutStart: true, reloadBase: base.item.c, farNm: 0, landCode: null, landPoint: null, sawAir: !ground[i] };
        continue;
      }
    }
    if (cur && p.t - cur.last.t > settings.legGapMs) {
      closeLeg(cur, cur.last, { gap: true, landed: !!cur.landPoint });
      cur = null;
    }
    if (!cur) {
      if (!ground[i]) cur = beginLeg(i);
    } else {
      if (cur.pts[cur.pts.length - 1] !== p) cur.pts.push(p);
      cur.last = p;
      markFar(cur, p);
      if (!ground[i]) {
        cur.sawAir = true;
        cur.landCode = null;
      } else {
        if (!cur.landPoint) cur.landPoint = p;
        const code = fieldCode(p, settings);
        if (code) cur.landCode = code;
        const stopped = stopIndex(pts, ground, i, settings) >= 0;
        if (stopped) {
          const originCode = cur.originCode;
          const otherField = !!(originCode && cur.landCode && originCode !== cur.landCode);
          const reloadStop = cur.farNm > settings.takeoffNearNm;
          const parked = parkBegins(pts, i, settings);
          let stayUntil = p.t;
          let taxiAgain = false;
          let nextAir = -1;
          for (let k = i + 1; k < pts.length; k++) {
            if (pts[k].t - pts[k - 1].t > settings.legGapMs) break;
            if (!ground[k]) {
              nextAir = k;
              break;
            }
            if (movingNow(pts[k], settings)) {
              taxiAgain = true;
              break;
            }
            stayUntil = pts[k].t;
          }
          const later = pts[i + 1];
          const lostOnGround = !later || later.t - p.t > settings.legGapMs;
          const heldStop = stayUntil - p.t >= settings.groundStillMs || (!taxiAgain && nextAir >= 0) || (!taxiAgain && !later);
          if (parked || lostOnGround || ((otherField || reloadStop) && heldStop)) {
            closeLeg(cur, p, { landed: true });
            cur = null;
          }
        }
      }
    }
    if (ground[i]) lastGnd = p;
  }
  if (cur) {
    const last = cur.last;
    const onGround = ground[pts.length - 1] && last === pts[pts.length - 1];
    if (onGround) closeLeg(cur, last, { landed: !!cur.landPoint || last.alt_baro === "ground" });
    else closeLeg(cur, last, { open: true });
  }

  const items = [];
  for (const leg of legs) {
    const landAt = leg.landed ? (leg.landPoint || leg.end) : null;
    if (onLeg) onLeg({ start: leg.start.t, origin: leg.origin || null, landed: landAt, pts: leg.pts, ground: leg.pts.map((point) => point.alt_baro === "ground" || ground[pts.findIndex((row) => row.t === point.t && row.lat === point.lat && row.lon === point.lon)]) });
    const zonePoint = leg.origin || leg.start;
    const farStart = farFromFields(zonePoint);
    const farEnd = farFromFields(leg.end);
    const zone = farStart ? "UTC" : tzFor(zonePoint.lat, zonePoint.lon);
    const endZone = farEnd ? "UTC" : tzFor(leg.end.lat, leg.end.lon);
    const from = !leg.origin ? (farStart ? "already airborne at " + farPlace(leg.start.lat, leg.start.lon) : "already airborne") : leg.reloadBase && leg.takeoffNotSeen ? leg.reloadBase : placeName(leg.origin, settings);
    let to = farEnd ? "signal lost at " + farPlace(leg.end.lat, leg.end.lon) : "signal lost";
    let landingNotSeen = !!leg.landingNotSeen && !leg.takeoffNotSeen;
    if (leg.landed) to = placeName(leg.landPoint || leg.end, settings);
    else if (leg.landingNotSeen && leg.reloadBase) to = leg.reloadBase;
    else {
      const guessed = likelyLandedCode(leg.end, settings);
      const originCode = leg.originCode || (leg.origin ? fieldCode(leg.origin, settings) : null);
      if (guessed && (leg.farNm > settings.takeoffNearNm || (originCode && guessed !== originCode))) {
        to = guessed;
        landingNotSeen = true;
      }
    }
    items.push({
      kind: "leg",
      t: leg.start.t,
      day: dayKey(leg.start.t, zone),
      start: leg.start.t,
      end: leg.end.t,
      zone,
      zoneShort: zoneShort(leg.start.t, zone),
      startClock: clockParts(leg.start.t, zone).text,
      endClock: clockParts(leg.end.t, zone).text,
      endZone,
      endZoneShort: zoneShort(leg.end.t, endZone),
      endStartClock: clockParts(leg.start.t, endZone).text,
      endEndClock: clockParts(leg.end.t, endZone).text,
      crossZone: zone !== endZone,
      minutes: clockMinutes(leg.start.t, leg.end.t, zone),
      from,
      to,
      landingNotSeen,
      takeoffNotSeen: !!leg.takeoffNotSeen,
      aboutStart: !!leg.aboutStart,
      aboutEnd: !!leg.aboutEnd,
      gap: !!leg.gap,
      open: !!leg.open,
      lastT: leg.end.t,
      countTime: true,
    });
  }
  const cross = items.find((item) => item.kind === "leg" && item.crossZone);
  if (cross) {
    for (const item of items) {
      if (item.kind !== "leg" && item.kind !== "ground" && item.kind !== "unseen" && item.kind !== "possible") continue;
      item.dayCross = true;
      item.altZone = cross.endZone;
      item.altZoneShort = zoneShort(item.start || item.t, cross.endZone);
      item.altStartClock = clockParts(item.start || item.t, cross.endZone).text;
      item.altEndClock = clockParts(item.end || item.t, cross.endZone).text;
    }
  }

  // Unseen legs: parked at one field, next parked at another, with no airborne point between.
  for (let i = 0; i < pts.length - 1; i++) {
    if (!ground[i]) continue;
    let j = i + 1;
    let sawAir = false;
    while (j < pts.length && !ground[j]) {
      sawAir = true;
      j += 1;
    }
    if (sawAir || j >= pts.length || !ground[j]) continue;
    const a = fieldOf(pts[i], settings);
    const b = fieldOf(pts[j], settings);
    if (a && b && a.code !== b.code) {
      const zone = tzFor(pts[j].lat, pts[j].lon);
      const dated = dayKey(pts[i].t, zone) !== dayKey(pts[j].t, zone);
      items.push({
        kind: "unseen",
        t: pts[j].t,
        day: dayKey(pts[j].t, zone),
        zone,
        from: a.code,
        to: b.code,
        zoneShort: zoneShort(pts[j].t, zone),
        startClock: whenClock(pts[i].t, zone, dated),
        endClock: whenClock(pts[j].t, zone, dated),
        countTime: false,
      });
    }
    i = j - 1;
  }

  // Ground stretches that are not taxi attached to a leg.
  const taxi = new Set();
  for (const leg of legs) {
    for (let k = 0; k < pts.length; k++) {
      if (ground[k] && pts[k].t >= leg.start.t && pts[k].t <= leg.end.t) taxi.add(k);
    }
  }

  let i = 0;
  while (i < pts.length) {
    if (!ground[i] || taxi.has(i)) {
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < pts.length && ground[j + 1] && !taxi.has(j + 1)) j += 1;
    addGroundMoves(items, pts.slice(i, j + 1), settings);
    i = j + 1;
  }

  items.sort((a, b) => a.t - b.t || String(a.kind).localeCompare(b.kind));
  return items;
}

function hasSpeed(point, settings) {
  return typeof point.gs === "number" && point.gs >= settings.moveSpeedKt;
}

function addGroundMoves(items, stretch, settings) {
  if (stretch.length < 2) return;
  const listed = [];
  let i = 0;
  while (i < stretch.length) {
    if (!hasSpeed(stretch[i], settings)) {
      i += 1;
      continue;
    }
    let lastSpeed = i;
    let j = i;
    let inARow = 1;
    let bestRow = 1;
    while (j + 1 < stretch.length) {
      const next = stretch[j + 1];
      if (next.t - stretch[j].t >= settings.taxiSitMs) break;
      if (hasSpeed(next, settings)) {
        inARow = hasSpeed(stretch[j], settings) ? inARow + 1 : 1;
        bestRow = Math.max(bestRow, inARow);
        j += 1;
        lastSpeed = j;
        continue;
      }
      let resume = -1;
      for (let k = j + 1; k < stretch.length && stretch[k].t - next.t < settings.groundStillMs; k++) {
        if (hasSpeed(stretch[k], settings)) {
          resume = k;
          break;
        }
      }
      if (resume < 0) break;
      inARow = 0;
      j = resume - 1;
    }
    const speedPts = stretch.slice(i, lastSpeed + 1).filter((point) => hasSpeed(point, settings));
    if (bestRow >= 2 && speedPts.length >= 2) {
      const before = items.length;
      emitSpeedMove(items, speedPts, stretch[Math.min(lastSpeed + 1, stretch.length - 1)], settings);
      if (items.length > before) {
        listed.push({ start: i, end: lastSpeed });
        if (i > 0 && stretch[i].t - stretch[i - 1].t >= settings.taxiSitMs) items[items.length - 1].aboutStart = true;
      }
    }
    i = lastSpeed + 1;
  }

  const insideListed = (index) => listed.some((move) => index >= move.start && index <= move.end);
  let anchor = -1;
  for (let n = 0; n < stretch.length; n++) {
    if (insideListed(n)) {
      anchor = -1;
      continue;
    }
    if (hasSpeed(stretch[n], settings)) continue;
    if (anchor < 0) {
      anchor = n;
      continue;
    }
    const moved = distFt(stretch[anchor], stretch[n], settings.feetPerNm);
    const err = Math.max(pointError(stretch[anchor]), pointError(stretch[n]));
    if (moved < settings.signalMoveFt || moved <= err) continue;
    let stayed = true;
    for (let k = n + 1; k < stretch.length && !hasSpeed(stretch[k], settings); k++) {
      if (distFt(stretch[anchor], stretch[k], settings.feetPerNm) + settings.possibleMoveFt < moved) {
        stayed = false;
        break;
      }
    }
    if (!stayed) continue;
    emitPossible(items, stretch[anchor], stretch[n], moved, settings);
    anchor = n;
  }
}

function emitSpeedMove(items, speedPts, endPoint, settings) {
  const span = distFt(speedPts[0], speedPts[speedPts.length - 1], settings.feetPerNm);
  const reach = reachFt(speedPts, settings);
  if (span < settings.groundMoveMinFt && reach < settings.groundMoveMinFt) return;
  const zone = tzFor(speedPts[0].lat, speedPts[0].lon);
  const field = fieldOf(speedPts[0], settings);
  const end = endPoint && endPoint.t >= speedPts[speedPts.length - 1].t ? endPoint : speedPts[speedPts.length - 1];
  items.push({
    kind: "ground",
    t: speedPts[0].t,
    day: dayKey(speedPts[0].t, zone),
    zone,
    place: field ? field.code : placeName(speedPts[0], settings),
    feet: Math.round(reach),
    zoneShort: zoneShort(speedPts[0].t, zone),
    startClock: clockParts(speedPts[0].t, zone).text,
    endClock: clockParts(end.t, zone).text,
    start: speedPts[0].t,
    end: end.t,
  });
}

function emitPossible(items, before, after, moved, settings) {
  const a = fieldOf(before, settings);
  const b = fieldOf(after, settings);
  if (a && b && a.code !== b.code) return;
  const zone = tzFor(after.lat, after.lon);
  const dated = dayKey(before.t, zone) !== dayKey(after.t, zone);
  items.push({
    kind: "possible",
    t: after.t,
    day: dayKey(after.t, zone),
    zone,
    place: a ? a.code : placeName(after, settings),
    feet: Math.round(moved),
    zoneShort: zoneShort(after.t, zone),
    startClock: whenClock(before.t, zone, dated),
    endClock: whenClock(after.t, zone, dated),
    start: before.t,
    end: after.t,
  });
}

export function rulesVersion(settings) {
  return String(settings.legsRulesVersion || 1);
}
