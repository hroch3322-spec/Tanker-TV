/**
 * Educated guess at which fire an aircraft worked on one leg.
 * Pure rules: no page code, no files, no network. Every limit comes from settings.
 */
import { tankerClass } from "../src/lib/place-rules.mjs";
import { round50 } from "./heights.mjs";

const DAY = 86400000;
const R = Math.PI / 180;

export function nm(a1, o1, a2, o2) {
  const h = Math.sin(((a2 - a1) * R) / 2) ** 2 + Math.cos(a1 * R) * Math.cos(a2 * R) * Math.sin(((o2 - o1) * R) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const between = (a, b) => nm(a.lat, a.lon, b.lat, b.lon);

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
function heading(a, b) {
  const y = (b.lat - a.lat) * 60;
  const x = (b.lon - a.lon) * 60 * Math.cos(a.lat * R);
  const deg = (Math.atan2(x, y) / R + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

/* ---------- Recorded fire and TFR fields ---------- */

function num(v) {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function time(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/.exec(String(v));
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3] || "00"}Z`);
  return Number.isFinite(t) ? t : null;
}

export const FIRE_EXTRA = ["ac", "pc", "disc", "st"];

/** Extra fire facts from a NIFC record. Missing facts are left out. */
export function fireExtras(at) {
  const out = {};
  const ac = num(at.IncidentSize ?? at.attr_IncidentSize);
  const pc = num(at.PercentContained ?? at.attr_PercentContained);
  const disc = time(at.FireDiscoveryDateTime ?? at.attr_FireDiscoveryDateTime);
  const st = at.POOState ?? at.attr_POOState;
  if (ac != null) out.ac = ac;
  if (pc != null) out.pc = pc;
  if (disc != null) out.disc = disc;
  if (st) out.st = String(st);
  return out;
}

export function keepFireExtras(next, prev) {
  if (!prev) return next;
  for (const k of FIRE_EXTRA) if (next[k] == null && prev[k] != null) next[k] = prev[k];
  return next;
}

/** "9500 feet MSL" -> { v: 9500, kind: "msl" }. kind is msl, agl, or fl. */
export function parseLimit(text) {
  const s = String(text || "").trim();
  if (/^(the )?(surface|sfc|ground|gnd)$/i.test(s)) return { v: 0, kind: "agl" };
  let m = /^(?:FL|flight level)\s*(\d+)$/i.exec(s);
  if (m) return { v: Number(m[1]), kind: "fl" };
  m = /^([\d,]+(?:\.\d+)?)\s*(?:feet|ft)?\s*(MSL|AGL|ALT|HEI)$/i.exec(s);
  if (!m) return null;
  return { v: Number(m[1].replace(/,/g, "")), kind: /MSL|ALT/i.test(m[2]) ? "msl" : "agl" };
}

export function parseBand(text) {
  const parts = String(text || "").split(/\s+to\s+/i);
  if (parts.length !== 2) return null;
  const bottom = parseLimit(parts[0]);
  const top = parseLimit(parts[1]);
  return bottom && top ? { bottom, top } : null;
}

const TFR_DETAIL = ["authority", "location", "begin", "end", "areas", "purpose"];
const hasDetail = (p) => !!(p && (p.authority || p.begin || (Array.isArray(p.areas) && p.areas.length)));

/** Add numeric limits, times, and the CFR part to a TFR record, keeping last good details. */
export function tfrRecord(data, prev) {
  const old = prev?.areas?.map((a) => a.properties).find(hasDetail);
  if (old && !data.areas.some((a) => hasDetail(a.properties))) {
    data.areas = data.areas.map((a) => {
      const p = { ...a.properties };
      for (const k of TFR_DETAIL) if (old[k] != null && old[k] !== "") p[k] = old[k];
      if (!p.reason && old.reason) p.reason = old.reason;
      if (!p.type && old.type) p.type = old.type;
      return { ...a, properties: p };
    });
  }
  const p = data.areas.map((a) => a.properties).find(hasDetail);
  if (!p) return data;
  const limits = (p.areas || []).map((a) => parseBand(a.altitude)).filter(Boolean);
  if (limits.length) data.limits = limits;
  const start = time(p.begin);
  const end = time(p.end);
  if (start != null) data.start = start;
  if (end != null) data.end = end;
  if (p.authority) data.cfr = String(p.authority);
  return data;
}

/* ---------- Shapes ---------- */

function polys(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  return [];
}

export function makeShape(geoms) {
  const list = geoms.flatMap(polys).filter((p) => Array.isArray(p) && p[0]?.length >= 3);
  if (!list.length) return null;
  const box = { s: 90, n: -90, w: 180, e: -180 };
  for (const poly of list) for (const [x, y] of poly[0]) {
    if (y < box.s) box.s = y;
    if (y > box.n) box.n = y;
    if (x < box.w) box.w = x;
    if (x > box.e) box.e = x;
  }
  return { list, box };
}

function boxGap(box, lat, lon) {
  const dy = Math.max(box.s - lat, lat - box.n, 0) * 60;
  const dx = Math.max(box.w - lon, lon - box.e, 0) * 60 * Math.cos(lat * R);
  return Math.hypot(dx, dy);
}

function inRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inShape(shape, lat, lon) {
  if (boxGap(shape.box, lat, lon) > 0) return false;
  return shape.list.some((poly) => inRing(lat, lon, poly[0]) && !poly.slice(1).some((h) => inRing(lat, lon, h)));
}

/** Distance to the edge in NM, 0 inside, Infinity past `cap`. */
export function edgeNm(shape, lat, lon, cap = Infinity) {
  if (boxGap(shape.box, lat, lon) > cap) return Infinity;
  if (inShape(shape, lat, lon)) return 0;
  const kx = 60 * Math.cos(lat * R);
  let best = Infinity;
  for (const poly of shape.list) {
    const ring = poly[0];
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - lon) * kx, ay = (ring[i - 1][1] - lat) * 60;
      const vx = (ring[i][0] - lon) * kx - ax, vy = (ring[i][1] - lat) * 60 - ay;
      const len = vx * vx + vy * vy;
      const u = len ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / len)) : 0;
      const d = Math.hypot(ax + u * vx, ay + u * vy);
      if (d < best) best = d;
    }
  }
  return best;
}

const shapeGeo = (shape) => ({ type: "MultiPolygon", coordinates: shape.list });

/* ---------- World at one time ---------- */

const norm = (id) => String(id || "").replace(/[{}]/g, "").trim().toLowerCase();
const plainName = (n) => String(n || "").trim().replace(/\s+(wild)?fire$/i, "").trim();
const fullName = (n) => (/^TFR \d/.test(n) || /\b(fire|complex)$/i.test(n) ? n : n + " Fire");

const shapeMemo = new WeakMap();
function memoShape(obj, make) {
  if (!shapeMemo.has(obj)) shapeMemo.set(obj, make());
  return shapeMemo.get(obj);
}

/**
 * Build the fires and TFRs known at `at`. Each row is { id, t, data } where t is
 * when it was recorded. Rows recorded after `until` are ignored.
 */
export function buildWorld({ fires = [], tfrs = [], perimeters = [] }, until, cfg) {
  const ok = (r) => r && r.data && (r.t == null || r.t <= until);
  const peris = [];
  for (const r of perimeters.filter(ok)) {
    const shape = memoShape(r.data, () => makeShape(r.data.parts?.length ? r.data.parts.map((p) => p.geometry) : [r.data.geometry]));
    if (shape) peris.push({ id: norm(r.data.irwin), name: plainName(r.data.name).toLowerCase(), shape, at: time(r.data.mappedAt) ?? r.t });
  }
  const byId = new Map(peris.filter((p) => p.id).map((p) => [p.id, p]));
  const out = [];
  for (const r of fires.filter(ok)) {
    const d = r.data;
    const lat = num(d.la), lon = num(d.lo);
    if (lat == null || lon == null) continue;
    const id = norm(d.irwin);
    let peri = id ? byId.get(id) : null;
    if (!peri) {
      const name = plainName(d.n).toLowerCase();
      peri = peris.find((p) => (!p.id || !id) && name && p.name === name && boxGap(p.shape.box, lat, lon) <= cfg.firePerimeterMatchNm) || null;
    }
    out.push({ key: id || r.id || `${d.n}|${lat}|${lon}`, name: plainName(d.n) || "Unnamed", lat, lon, ac: num(d.ac), pc: num(d.pc), disc: time(d.disc), peri });
  }
  const zones = [];
  for (const r of tfrs.filter(ok)) {
    const z = readTfr(r);
    if (z) zones.push(z);
  }
  return { fires: out, tfrs: zones };
}

const NEVER = /\b(vip|stadium|space|security|air\s*shows?|airshows?|sports?|special security)\b/i;
const NEVER_CFR = /(91\.141|91\.143|91\.145|99\.7)/;
const FIRE_WORD = /\b(wild)?fires?\b/i;

function readTfr(r) {
  const d = r.data;
  const areas = Array.isArray(d.areas) ? d.areas : [];
  const p = areas.find((a) => hasDetail(a.properties))?.properties || areas[0]?.properties || {};
  const cfr = String(d.cfr || p.authority || "");
  const type = String(p.type || "");
  const reason = [p.reason, p.purpose].filter(Boolean).join(" ");
  if (NEVER.test(type) || NEVER_CFR.test(cfr)) return null;
  if (!/91\.137\s*\(?a\)?\s*\(?2\)?/i.test(cfr) && !/hazard/i.test(type)) return null;
  const limits = d.limits?.length ? d.limits : (p.areas || []).map((a) => parseBand(a.altitude)).filter(Boolean);
  if (!limits.length) return null;
  const shape = memoShape(d, () => makeShape(areas.map((a) => a.geometry)));
  if (!shape) return null;
  return { id: d.notam || r.id, reason, shape, limits, start: d.start ?? time(p.begin), end: d.end ?? time(p.end), at: d.start ?? time(p.begin) ?? r.t };
}

export function fireActive(f, at, cfg) {
  if (f.ac == null || f.pc == null || f.disc == null) return false;
  if (f.pc >= cfg.fireActiveContained || f.disc > at) return false;
  return at - f.disc <= cfg.fireActiveDays * DAY || f.ac >= cfg.fireActiveAcres;
}

function fireDist(f, p, cap) {
  if (f.peri) return edgeNm(f.peri.shape, p.lat, p.lon, cap);
  if (Math.abs(f.lat - p.lat) * 59 > cap) return Infinity;
  return nm(f.lat, f.lon, p.lat, p.lon);
}

/* ---------- Aircraft ---------- */

/** "drop" for tankers, "scoop" for scoopers, "watch" for leads and air attack. */
export function workRole(ship) {
  if (!ship) return null;
  if (tankerClass(ship)) return "drop";
  if (ship.k === "scooper") return "scoop";
  if (ship.k === "lead" || ship.k === "aa") return "watch";
  return null;
}

/* ---------- Which points matter ---------- */

function trackBox(points) {
  const box = { s: 90, n: -90, w: 180, e: -180 };
  for (const p of points) {
    box.s = Math.min(box.s, p.lat); box.n = Math.max(box.n, p.lat);
    box.w = Math.min(box.w, p.lon); box.e = Math.max(box.e, p.lon);
  }
  return box;
}
function boxesMeet(a, b, padNm) {
  const dy = padNm / 60, dx = dy / Math.max(0.2, Math.cos(((a.s + a.n) / 2) * R));
  return a.s - dy <= b.n && b.s - dy <= a.n && a.w - dx <= b.e && b.w - dx <= a.e;
}

/**
 * Narrow the world to what this leg came near, and list the points whose
 * ground height is needed. `leg` = { points, origin, landed, inUS(p) }.
 */
export function planLeg(leg, world, role, cfg) {
  const pts = leg.points;
  if (!role || pts.length < 2) return null;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const box = trackBox(pts);
  const reach = Math.max(cfg.fireSceneNm, cfg.fireWatchNm);
  const tfrs = world.tfrs.filter((z) => (z.start == null || z.start <= t1) && (z.end == null || z.end >= t0) && boxesMeet(box, z.shape.box, 0) && pts.some((p) => !p.ground && inShape(z.shape, p.lat, p.lon)));
  const fires = world.fires.filter((f) => fireActive(f, t0, cfg) && boxesMeet(box, f.peri ? f.peri.shape.box : { s: f.lat, n: f.lat, w: f.lon, e: f.lon }, reach) && pts.some((p) => !p.ground && fireDist(f, p, reach) <= reach));
  if (!tfrs.length && !fires.length) return null;

  const usable = pts.map((p, i) => {
    if (p.ground) return false;
    const before = i > 0 ? p.t - pts[i - 1].t : Infinity;
    const after = i < pts.length - 1 ? pts[i + 1].t - p.t : Infinity;
    if (before > cfg.fireGapMs && after > cfg.fireGapMs) return false;
    if (leg.origin && p.t - t0 <= cfg.fireFieldMs && between(p, leg.origin) <= cfg.fireFieldNm) return false;
    if (leg.landed && t1 - p.t <= cfg.fireFieldMs && between(p, leg.landed) <= cfg.fireFieldNm) return false;
    return leg.inUS ? leg.inUS(p) : true;
  });
  if (!usable.some(Boolean)) return null;

  // Thin long tracks, keeping every point near a fire or TFR when possible.
  const near = pts.map((p, i) => usable[i] && (tfrs.some((z) => edgeNm(z.shape, p.lat, p.lon, 1) <= 1) || fires.some((f) => fireDist(f, p, reach) <= reach)));
  const wantAll = fires.length > 0 && role !== "watch";
  const pick = (test, step) => {
    const out = [];
    let last = -Infinity;
    pts.forEach((p, i) => {
      if (test(i) && p.t - last >= step) { out.push(i); last = p.t; }
    });
    return out;
  };
  const fit = (test, budget) => {
    let step = 0;
    let out = pick(test, step);
    while (out.length > budget) {
      step = step ? step * 1.5 : cfg.fireSampleMs;
      out = pick(test, step);
    }
    return out;
  };
  let sample = fit((i) => near[i], cfg.fireMaxSamples);
  if (wantAll) sample = sample.concat(fit((i) => usable[i] && !near[i], Math.max(cfg.fireMaxSamples / 2, cfg.fireMaxSamples - sample.length))).sort((a, b) => a - b);
  if (!sample.length) return null;
  return { tfrs, fires, sample, usable, world };
}

/* ---------- Judging ---------- */

const ft = (v) => Math.max(0, round50(v)).toLocaleString("en-US");
const mins = (ms) => Math.max(1, Math.round(ms / 60000)) + " min";

function spanMs(list, cfg) {
  let total = 0;
  for (let i = 1; i < list.length; i++) {
    const dt = list[i].t - list[i - 1].t;
    if (list[i].k === list[i - 1].k + 1 && dt <= cfg.fireGapMs) total += dt;
  }
  return total;
}

function lowest(list) {
  let best = null;
  for (const p of list) if (p.heightFt != null && (!best || p.heightFt < best.heightFt)) best = p;
  return best;
}

/** First later point clearly away from the area, or null. */
function leftAfter(leg, from, dist, limit, cfg) {
  for (const p of leg.points) {
    if (p.t <= from.t) continue;
    if (p.t - from.t > cfg.fireAwayMs) break;
    if (dist(p) >= limit + cfg.fireAwayNm) return p;
  }
  return null;
}

/** The field landed at, when the aircraft climbed after `low` and then landed. */
function landedAfter(leg, low, cfg) {
  if (!leg.landed || !leg.landedAt) return null;
  for (const q of leg.points) {
    if (q.t <= low.t || q.ground) continue;
    const alt = q.altFt ?? (typeof q.alt_baro === "number" ? q.alt_baro : null);
    const base = q.altFt != null ? low.altFt : low.baroFt;
    if (alt != null && base != null && alt - base >= cfg.fireClimbFt) return leg.landedAt;
  }
  return null;
}

function gapInside(leg, list, cfg) {
  const pts = leg.points, a = list[0].t, b = list[list.length - 1].t;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t >= a && pts[i - 1].t <= b && pts[i].t - pts[i - 1].t > cfg.fireGapMs) return true;
  }
  return false;
}

function limitMsl(lim, p) {
  if (lim.kind === "msl") return { have: p.altFt, at: lim.v };
  if (lim.kind === "fl") return { have: p.baroFt ?? p.altFt, at: lim.v * 100 };
  if (p.groundFt == null) return { have: p.altFt, at: null };
  return { have: p.altFt, at: p.groundFt + lim.v };
}

/** Room below the top when inside the band, else null. Several areas use the lowest top. */
function roomBelowTop(z, p) {
  if (p.altFt == null) return null;
  let room = Infinity, floor = Infinity;
  for (const l of z.limits) {
    const top = limitMsl(l.top, p);
    if (top.at == null) return null;
    room = Math.min(room, top.at - top.have);
    const surface = l.bottom.kind === "agl" && l.bottom.v === 0;
    const bot = surface ? { have: 0, at: -Infinity } : limitMsl(l.bottom, p);
    if (bot.at == null) return null;
    floor = Math.min(floor, bot.at - bot.have);
  }
  return room >= 0 && floor <= 0 ? room : null;
}

const STOP = /^(the|a|an|for|of|to|on|at|in|near|support|supporting|fighting|wild|wildland|forest|brush|grass|active|ongoing|large|and|due|provide|safe|environment|firefighting|suppression|operations|this|from|by|with|over|around|protect|aircraft|relief|associated|hazard|hazards|temporary|flight|restrictions?)$/i;
export function nameInReason(reason) {
  const re = /((?:[A-Za-z0-9'’.-]+\s+){1,4})(?:wild)?fire\b/gi;
  let m;
  while ((m = re.exec(String(reason || "")))) {
    const words = m[1].trim().split(/\s+/);
    const kept = [];
    for (let i = words.length - 1; i >= 0; i--) {
      if (STOP.test(words[i]) || /\.$/.test(words[i]) || /^\d+$/.test(words[i])) break;
      kept.unshift(words[i]);
    }
    if (kept.length) {
      const name = kept.join(" ");
      return name === name.toUpperCase() ? name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : name;
    }
  }
  return null;
}

function mentions(reason, name) {
  const clean = (s) => " " + String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  return name.length > 1 && clean(reason).includes(clean(name));
}

function inPattern(p, cfg, edge) {
  return p.fieldFt != null && p.fieldNm <= cfg.firePatternNm && p.altFt - p.fieldFt < cfg.firePatternFt && edge > cfg.firePatternEdgeNm;
}

/** Fires that belong to a fire TFR, or null when it is not one. */
function tfrFires(z, world, at, cfg) {
  const word = FIRE_WORD.test(z.reason);
  const inside = world.fires.filter((f) => inShape(z.shape, f.lat, f.lon) && (word ? f.disc == null || f.disc <= at : fireActive(f, at, cfg)));
  return word || inside.length ? inside : null;
}

function judgeTfr(z, all, world, role, leg, cfg, clock) {
  const inside = tfrFires(z, world, all[0].t, cfg);
  if (!inside) return null;
  const over = all.filter((p) => (z.start == null || p.t >= z.start) && (z.end == null || p.t <= z.end) && inShape(z.shape, p.lat, p.lon));
  if (!over.length) return null;
  const edge = (p) => Math.min(Infinity, ...inside.map((f) => fireDist(f, p, cfg.firePatternEdgeNm)));
  const band = [];
  for (const p of over) {
    const room = roomBelowTop(z, p);
    if (room != null && !inPattern(p, cfg, edge(p))) band.push(Object.assign(p, { room }));
  }
  const spent = spanMs(band, cfg);
  if (spent < cfg.fireTfrMinMs) return null;

  const low = lowest(band);
  const anchor = low || band[Math.floor(band.length / 2)];
  const named = inside.filter((f) => mentions(z.reason, f.name));
  const pool = named.length ? named : inside;
  const fire = pool.slice().sort((a, b) => fireDist(a, anchor, Infinity) - fireDist(b, anchor, Infinity))[0] || null;
  const name = fire ? fire.name : nameInReason(z.reason) || `TFR ${z.id}`;
  const why = [`Inside TFR ${z.id} for ${mins(spent)}.`];
  if (low) why.push(`Lowest seen about ${ft(low.heightFt)} ft AGL at ${clock(low.t)}.`);
  else why.push("Height unknown.");
  const base = { names: [name], t: band[0].t, low, tfr: z, fire, strong: true };

  if (band.every((p) => p.room <= cfg.fireTfrTopBandFt)) {
    why.push(`Only seen within ${cfg.fireTfrTopBandFt} ft of the top.`);
    return { ...base, kind: "unclear", why };
  }
  const missing = band.some((p) => p.heightFt == null);
  const gap = gapInside(leg, band, cfg);
  const last = leg.points[leg.points.length - 1];
  const lost = !leg.landed && inShape(z.shape, last.lat, last.lon);
  const away = leftAfter(leg, band[band.length - 1], (p) => edgeNm(z.shape, p.lat, p.lon, cfg.fireAwayNm + 1), 0, cfg);
  if (role === "drop" && low && low.heightFt < cfg.fireTfrDropFt && !gap && !lost && !missing) {
    const field = away ? null : landedAfter(leg, low, cfg);
    if (away || field) {
      why.push(away ? `Then left ${heading(low, away)}.` : `Then landed at ${field}.`);
      return { ...base, kind: "drop", why };
    }
  }
  if (lost) why.push("Signal was lost inside.");
  else if (gap) why.push("The signal had gaps there.");
  if (missing && low) why.push("Some heights unknown.");
  return { ...base, kind: "worked", why };
}

function lowPasses(all, cfg) {
  const passes = [];
  let cur = null;
  for (const p of all) {
    if (p.heightFt == null || p.heightFt >= cfg.fireTrainFt) continue;
    if (p.fieldNm != null && p.fieldNm <= cfg.firePatternNm) continue;
    if (!cur || p.t - cur[cur.length - 1].t > cfg.firePassSplitMs) passes.push((cur = []));
    cur.push(p);
  }
  return passes;
}

function judgeFire(f, all, role, leg, cfg, clock, passes) {
  const reach = role === "watch" ? cfg.fireWatchNm : cfg.fireSceneNm;
  const dist = (p) => fireDist(f, p, reach + cfg.fireAwayNm + 1);
  const close = [];
  for (const p of all) {
    const d = dist(p);
    if (d <= reach && !inPattern(p, cfg, d)) close.push({ ...p, d });
  }
  if (!close.length) return null;
  const base = { names: [f.name], keys: [f.key], fire: f, tfr: null, strong: false };

  if (role === "watch") {
    const seen = close.filter((p) => p.heightFt != null && p.heightFt < cfg.fireWatchFt);
    const spent = spanMs(seen, cfg);
    if (spent < cfg.fireWatchMs) return null;
    const low = lowest(seen);
    return { ...base, kind: "worked", t: seen[0].t, low, best: low.heightFt, d: Math.min(...seen.map((p) => p.d)),
      why: [`Within ${cfg.fireWatchNm} NM for ${mins(spent)}.`, `Lowest seen about ${ft(low.heightFt)} ft AGL at ${clock(low.t)}.`] };
  }

  const slow = close.filter((p) => typeof p.gs === "number" && p.gs < cfg.fireSceneKt);
  const scene = slow.filter((p) => p.heightFt != null && p.heightFt < cfg.fireSceneFt);
  const spent = spanMs(scene, cfg);
  if (spent < cfg.fireSceneMs) {
    // Without heights we can't tell. Remember that so the caller retries.
    const blind = slow.filter((p) => p.heightFt == null && p.d <= cfg.fireWorkNm);
    return spanMs(blind, cfg) >= cfg.fireSceneMs ? { ...base, kind: "unknown", t: blind[0].t, why: ["Height unknown."] } : null;
  }
  const work = scene.filter((p) => p.heightFt < cfg.fireWorkFt && p.d <= cfg.fireWorkNm);
  if (!work.length) return null;


  const low = lowest(work);
  const why = [`Within ${cfg.fireSceneNm} NM for ${mins(spent)}.`, `Lowest seen about ${ft(low.heightFt)} ft AGL at ${clock(low.t)}.`];
  const out = { ...base, kind: "worked", t: work[0].t, low, best: low.heightFt, d: Math.min(...work.map((p) => p.d)), why };
  const missing = close.some((p) => p.heightFt == null);
  const gap = gapInside(leg, work, cfg);
  if (gap) why.push("The signal had gaps there.");
  if (missing) why.push("Some heights unknown.");
  if (role !== "drop" || gap || missing) return out;

  for (const p of work) {
    if (p.heightFt >= cfg.fireDropFt || p.d > cfg.fireDropNm) continue;
    let climbed = false;
    for (const q of leg.points) {
      if (q.t <= p.t) continue;
      if (q.t - p.t > cfg.fireClimbMs) break;
      const alt = q.altFt ?? (typeof q.alt_baro === "number" ? q.alt_baro : null);
      const base = q.altFt != null ? p.altFt : p.baroFt;
      if (alt != null && base != null && alt - base >= cfg.fireClimbFt) { climbed = true; break; }
    }
    if (!climbed) continue;
    const away = leftAfter(leg, p, dist, cfg.fireDropNm, cfg);
    if (!away && !leg.landedAt) continue;
    why.push(away ? `Then climbed and left ${heading(p, away)}.` : `Then landed at ${leg.landedAt}.`);
    return { ...out, kind: "drop", low: p.heightFt === low.heightFt ? p : low };
  }
  return out;
}

function apart(a, b, cfg) {
  return fireDist(a.fire, b.low, cfg.fireApartNm) > cfg.fireApartNm && fireDist(b.fire, a.low, cfg.fireApartNm) > cfg.fireApartNm;
}

function choose(found, cfg) {
  const left = found.slice().sort((a, b) => a.best - b.best || a.d - b.d);
  const picked = [];
  while (left.length) {
    const top = left.shift();
    const rivals = left.filter((o) => !apart(top, o, cfg));
    for (const o of rivals) left.splice(left.indexOf(o), 1);
    const ties = rivals.filter((o) => o.d <= top.d + cfg.fireTieNm && o.best <= top.best + cfg.fireTieFt);
    if (ties.length) {
      const group = [top, ...ties].sort((a, b) => a.names[0].localeCompare(b.names[0]));
      picked.push({ ...top, kind: "unclear", names: group.map((g) => g.names[0]), fires: group.map((g) => g.fire), why: [...top.why, "These fires are too close together to tell apart."] });
    } else picked.push(top);
  }
  return picked;
}

export function answerText(a, role) {
  if (a.kind === "unclear") return "Fire unclear: " + a.names.join(" or ");
  if (a.kind === "unknown") return "Height unknown";
  const name = fullName(a.names[0]);
  if (a.kind === "drop") return "Likely dropped · " + name;
  return role === "drop" ? `Worked ${name}, drop not seen` : `Worked ${name}`;
}

/**
 * Judge one leg. `samples` are the planned points with altFt, baroFt, heightFt,
 * groundFt, and fieldNm/fieldFt for the nearest airport when there is one.
 * Returns null when there is nothing to say.
 */
export function judgeLeg(leg, plan, samples, role, cfg) {
  if (!plan) return null;
  const all = samples.map((p, k) => ({ ...p, k }));
  if (!all.length) return null;
  const zone = leg.zone || "UTC";
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const clock = (t) => fmt.format(new Date(t));

  const found = [];
  const covered = new Set();
  for (const z of plan.tfrs) {
    // A fire under its own TFR is judged by the TFR alone.
    for (const f of tfrFires(z, plan.world, all[0].t, cfg) || []) covered.add(f.key);
    const a = judgeTfr(z, all, plan.world, role, leg, cfg, clock);
    if (!a) continue;
    if (!found.some((o) => o.names[0] === a.names[0])) found.push(a);
  }
  const passes = role === "watch" ? [] : lowPasses(all, cfg);
  const loose = [], blind = [];
  for (const f of plan.fires) {
    if (covered.has(f.key)) continue;
    const a = judgeFire(f, all, role, leg, cfg, clock, passes);
    if (!a) continue;
    if (a.kind === "unknown") blind.push(a);
    else if (!found.some((o) => o.low && !apart(o.fire ? o : { ...o, fire: { lat: o.low.lat, lon: o.low.lon } }, a, cfg))) loose.push(a);
  }
  // Passes at another fire this leg worked are not training.
  const worked = [...loose.map((a) => a.fire), ...found.map((a) => a.fire).filter(Boolean)];
  const kept = loose.filter((a) => {
    const on = (f, pass) => pass.some((p) => fireDist(f, p, cfg.fireTrainNm) <= cfg.fireTrainNm);
    const others = worked.filter((f) => f !== a.fire);
    const counted = passes.filter((pass) => on(a.fire, pass) || !others.some((f) => on(f, pass)));
    const off = counted.filter((pass) => !on(a.fire, pass)).length;
    return !counted.length || off / counted.length < cfg.fireTrainShare;
  });
  found.push(...choose(kept, cfg));
  found.sort((a, b) => a.t - b.t);
  const unknown = all.some((p) => p.groundFt == null);
  if (!found.length) {
    if (!blind.length) return unknown ? { items: [], retry: true } : null;
    return { items: [{ kind: "unknown", text: answerText(blind[0], role), names: [], why: "Height unknown." }], retry: true };
  }
  const items = found.map((a) => ({
    kind: a.kind,
    text: answerText(a, role) + (a.low ? "" : " · height unknown"),
    names: a.kind === "unclear" ? [] : a.names,
    why: a.why.join(" "),
    low: a.low ? { lat: a.low.lat, lon: a.low.lon, t: a.low.t, label: `Lowest pass, about ${ft(a.low.heightFt)} ft AGL` } : null,
    edges: (a.fires || [a.fire]).filter((f) => f?.peri).map((f) => ({ name: f.name, at: f.peri.at ?? null, geometry: shapeGeo(f.peri.shape) })),
    tfr: a.tfr ? { id: a.tfr.id, at: a.tfr.at ?? null, geometry: shapeGeo(a.tfr.shape) } : null,
  }));
  return unknown ? { items, retry: true } : { items };
}
