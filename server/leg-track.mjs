import { buildDayItems, farFromFields, groundFlags, zoneForPoint } from "./legs.mjs";
import { farPlace, isFarPlace } from "../src/lib/place-rules.mjs";
import { fillAltitudes, heightAboveGround, round50 } from "./heights.mjs";
import { groundElevations } from "./terrain.mjs";

function groundMask(points, settings) {
  return groundFlags(points, settings);
}

function denverDay(ms) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

function windowPoints(recorder, hex, day) {
  const from = Date.parse(day + "T00:00:00-07:00") - 86400000;
  const to = Date.parse(day + "T00:00:00-07:00") + 2 * 86400000;
  const windowPts = recorder.readHistory(hex, from, to);
  const earlier = recorder.lastPointBefore(hex, from);
  const points = earlier && !windowPts.some((point) => point.t === earlier.t) ? [earlier, ...windowPts] : windowPts;
  return points.filter((point) => point && Number.isFinite(point.t)).sort((a, b) => a.t - b.t);
}

function sliceItem(points, item, settings) {
  const flags = groundMask(points, settings);
  if (item.kind === "leg") {
    const core = points.filter((point) => point.t >= item.start && point.t <= item.end);
    return { points: core, flags, allGround: false };
  }
  const start = item.start || item.t;
  const end = item.end || item.t;
  return { points: points.filter((point) => point.t >= start && point.t <= end), flags, allGround: true };
}

function pointIsGround(points, flags, point, allGround) {
  if (allGround) return true;
  const index = points.findIndex((row) => row.t === point.t && row.lat === point.lat && row.lon === point.lon);
  return index >= 0 ? flags[index] : point.alt_baro === "ground";
}

async function decorate(dataDir, hex, key, sliced, windowPoints, settings) {
  const points = sliced.points;
  const alts = fillAltitudes(points);
  const elev = await groundElevations(dataDir, points);
  // One answer per tenth of a degree keeps long tracks quick.
  const memo = new Map();
  const far = (point) => {
    const cell = point.lat.toFixed(1) + "," + point.lon.toFixed(1);
    if (!memo.has(cell)) memo.set(cell, farFromFields(point));
    return memo.get(cell);
  };
  const out = points.map((point, index) => {
    const ground = sliced.groundByPoint ? sliced.groundByPoint[index] : pointIsGround(windowPoints, sliced.flags, point, sliced.allGround);
    const alt = ground ? null : alts[index];
    const groundFt = elev.feet[index];
    const height = heightAboveGround(alt, groundFt, ground);
    return {
      t: point.t,
      lat: point.lat,
      lon: point.lon,
      ground,
      gs: typeof point.gs === "number" ? point.gs : null,
      altFt: alt == null ? null : round50(alt),
      heightFt: height == null ? null : round50(height),
      groundFt: groundFt == null ? null : Math.round(groundFt),
      ...(far(point) ? { far: farPlace(point.lat, point.lon) } : {}),
    };
  });
  return { points: out, heightsUnavailable: elev.failed || out.some((point) => !point.ground && point.groundFt == null) };
}

function labelFor(item, end) {
  const spot = end ? item.to || item.place : item.from || item.place;
  if (isFarPlace(spot)) return spot;
  if (item.kind !== "leg") return end ? "End" : "Start";
  if (!end && (item.takeoffNotSeen || item.aboutStart || item.from === "already airborne")) return "Signal lost";
  if (end && (item.to === "signal lost" || (item.gap && (!item.to || item.to === "signal lost")))) return "Signal lost";
  const place = end ? item.to : item.from;
  return place && place !== "signal lost" && place !== "airborne now" ? place : "Signal lost";
}

export async function legTrack(opts) {
  const { recorder, dataDir, hex, start, today, settings } = opts;
  const day = today ? denverDay(opts.now) : denverDay(start);
  const points = windowPoints(recorder, hex, day);
  const items = buildDayItems(points, settings, hex);
  if (today) {
    const lastPoint = points[points.length - 1];
    const here = lastPoint ? zoneForPoint(lastPoint.lat, lastPoint.lon) : "America/Denver";
    const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: here, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(opts.now));
    const todays = items.filter((item) => item.day === (here === "UTC" || here === "Pacific/Honolulu" ? localDay : day) && (item.kind === "leg" || item.kind === "ground"));
    if (!todays.length) return { status: 404, body: { ok: false, error: "Nothing recorded today." } };
    const chunks = { points: [], flags: groundMask(points, settings), allGround: false, groundByPoint: [] };
    for (const item of todays) {
      const sliced = sliceItem(points, item, settings);
      for (const point of sliced.points) {
        chunks.points.push(point);
        chunks.groundByPoint.push(pointIsGround(points, sliced.flags, point, sliced.allGround));
      }
    }
    const decorated = await decorate(dataDir, hex, "today-" + day, chunks, points, settings);
    const first = todays[0];
    const last = todays[todays.length - 1];
    const firstSpot = first.from || first.place;
    const lastSpot = last.to || last.place;
    const far = first.zone === "UTC" || isFarPlace(firstSpot) || isFarPlace(lastSpot);
    const cross = todays.find((item) => item.dayCross);
    return {
      status: 200,
      body: {
        ok: true,
        hex,
        kind: "today",
        day,
        zone: first.zone || null,
        zoneShort: first.zoneShort,
        ...(far ? { from: firstSpot, to: lastSpot, startLabel: firstSpot, endLabel: lastSpot } : {}),
        ...(cross ? { dayCross: true, altZone: cross.altZone, altZoneShort: cross.altZoneShort, altStartClock: cross.altStartClock, altEndClock: cross.altEndClock } : {}),
        points: decorated.points,
        heightsUnavailable: decorated.heightsUnavailable,
        items: todays.map((item) => ({ kind: item.kind, start: item.start || item.t, end: item.end || item.t })),
      },
    };
  }
  const item = items.find((row) => (row.start || row.t) === start);
  if (!item) return { status: 404, body: { ok: false, error: "No such leg or ground move." } };
  if (item.kind !== "leg" && item.kind !== "ground") return { status: 400, body: { ok: false, error: "That item has no track." } };
  const trackPoints = sliceItem(points, item, settings);
  if (!trackPoints.points.length) return { status: 404, body: { ok: false, error: "No such leg or ground move." } };
  const fire = item.kind === "leg" && opts.fireHistory ? opts.fireHistory.answers(hex, [item], { full: true }).get(item.start) : null;
  const decorated = await decorate(dataDir, hex, String(item.start || item.t), trackPoints, points, settings);
  return {
    status: 200,
    body: {
      ok: true,
      hex,
      kind: item.kind,
      start: item.start || item.t,
      end: item.end || item.t,
      minutes: item.minutes ?? null,
      from: item.from || item.place || null,
      to: item.to || item.place || null,
      zone: item.zone || null,
      zoneShort: item.zoneShort,
      startClock: item.startClock,
      endClock: item.endClock,
      endZone: item.endZone || item.zone || null,
      endZoneShort: item.endZoneShort || item.zoneShort,
      endStartClock: item.endStartClock || item.startClock,
      endEndClock: item.endEndClock || item.endClock,
      crossZone: !!item.crossZone,
      dayCross: !!item.dayCross,
      altZone: item.altZone || null,
      altZoneShort: item.altZoneShort || null,
      altStartClock: item.altStartClock || null,
      altEndClock: item.altEndClock || null,
      startLabel: labelFor(item, false),
      endLabel: labelFor(item, true),
      open: !!item.open,
      day: item.day,
      feet: item.feet ?? null,
      aboutStart: !!item.aboutStart,
      aboutEnd: !!item.aboutEnd,
      gap: !!item.gap,
      landingNotSeen: !!item.landingNotSeen,
      takeoffNotSeen: !!item.takeoffNotSeen,
      ...(fire ? { fire } : {}),
      points: decorated.points,
      heightsUnavailable: decorated.heightsUnavailable,
    },
  };
}
