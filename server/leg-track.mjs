import { buildDayItems } from "./legs.mjs";
import { fillAltitudes, heightAboveGround, round50 } from "./heights.mjs";
import { groundElevations } from "./elevation.mjs";

function onGround(point) {
  return point.alt_baro === "ground";
}

function hasSpeed(point, settings) {
  return typeof point.gs === "number" && point.gs >= settings.moveSpeedKt;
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

function taxiBefore(points, startT, settings) {
  const startIdx = points.findIndex((point) => point.t === startT);
  if (startIdx <= 0) return [];
  const out = [];
  for (let k = startIdx - 1; k >= 0 && onGround(points[k]); k--) {
    if (points[k + 1].t - points[k].t >= settings.taxiSitMs) break;
    if (hasSpeed(points[k], settings)) out.push(points[k]);
  }
  return out.reverse();
}

function taxiAfter(points, endT, settings) {
  const endIdx = points.findIndex((point) => point.t === endT);
  if (endIdx < 0) return [];
  const out = [];
  for (let k = endIdx + 1; k < points.length && onGround(points[k]); k++) {
    if (points[k].t - points[k - 1].t >= settings.taxiSitMs) break;
    if (hasSpeed(points[k], settings)) out.push(points[k]);
  }
  return out;
}

function sliceItem(points, item, settings) {
  if (item.kind === "leg") {
    const core = points.filter((point) => point.t >= item.start && point.t <= item.end);
    return [...taxiBefore(points, item.start, settings), ...core, ...taxiAfter(points, item.end, settings)];
  }
  const start = item.start || item.t;
  const end = item.end || item.t;
  return points.filter((point) => point.t >= start && point.t <= end);
}

async function decorate(dataDir, hex, key, points, settings) {
  const alts = fillAltitudes(points);
  const elev = await groundElevations(dataDir, hex, key, points, true);
  const out = points.map((point, index) => {
    const ground = onGround(point);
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
    };
  });
  return { points: out, heightsUnavailable: elev.failed || out.some((point) => !point.ground && point.groundFt == null) };
}

function labelFor(item, end) {
  if (item.kind !== "leg") return end ? "End" : "Start";
  if (!end && (item.takeoffNotSeen || item.aboutStart || item.from === "already airborne")) return "Signal lost";
  if (end && (item.landingNotSeen || item.to === "signal lost" || item.gap)) return "Signal lost";
  const place = end ? item.to : item.from;
  return place && place !== "signal lost" && place !== "airborne now" ? place : "Signal lost";
}

export async function legTrack(opts) {
  const { recorder, dataDir, hex, start, today, settings } = opts;
  const day = today ? denverDay(opts.now) : denverDay(start);
  const points = windowPoints(recorder, hex, day);
  const items = buildDayItems(points, settings);
  if (today) {
    const todays = items.filter((item) => item.day === day && (item.kind === "leg" || item.kind === "ground"));
    if (!todays.length) return { status: 404, body: { ok: false, error: "Nothing recorded today." } };
    const chunks = [];
    for (const item of todays) chunks.push(...sliceItem(points, item, settings));
    const decorated = await decorate(dataDir, hex, "today-" + day, chunks, settings);
    return {
      status: 200,
      body: {
        ok: true,
        hex,
        kind: "today",
        day,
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
  if (!trackPoints.length) return { status: 404, body: { ok: false, error: "No such leg or ground move." } };
  const decorated = await decorate(dataDir, hex, String(item.start || item.t), trackPoints, settings);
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
      startLabel: labelFor(item, false),
      endLabel: labelFor(item, true),
      open: !!item.open,
      points: decorated.points,
      heightsUnavailable: decorated.heightsUnavailable,
    },
  };
}
