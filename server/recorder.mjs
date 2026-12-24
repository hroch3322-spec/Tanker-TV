/**
 * Background recorder: roster positions, fires, TFRs, and perimeters.
 * Distances and times come from recorder-settings.json.
 */
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SETTINGS = join(HERE, "recorder-settings.json");
const R_NM = 3440.065;

export function loadRecorderSettings(path = process.env.ATV_RECORDER_SETTINGS || DEFAULT_SETTINGS) {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  return raw;
}

function rad(d) {
  return (d * Math.PI) / 180;
}

export function distNM(a1, o1, a2, o2) {
  const p1 = rad(a1);
  const p2 = rad(a2);
  const dp = rad(a2 - a1);
  const dl = rad(o2 - o1);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distFt(a1, o1, a2, o2, feetPerNm) {
  return distNM(a1, o1, a2, o2) * feetPerNm;
}

export function normIrwin(raw) {
  return String(raw || "")
    .replace(/[{}]/g, "")
    .trim()
    .toLowerCase();
}

function hashOf(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function atomicWrite(file, text) {
  const tmp = file + ".tmp";
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

function dirBytes(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    total += st.isDirectory() ? dirBytes(path) : st.size;
  }
  return total;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** Local meters from a lat/lon origin, good enough for a few hundred feet. */
function toXY(lat, lon, lat0) {
  const mLat = 111132.92;
  const mLon = 111412.84 * Math.cos(rad(lat0));
  return [lon * mLon, lat * mLat];
}

function pointLineDistM(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

export function simplifyRing(ring, maxFt) {
  if (!Array.isArray(ring) || ring.length < 4) return ring;
  const lat0 = ring[0][1];
  const pts = ring.map(([lon, lat]) => toXY(lat, lon, lat0));
  const keep = new Array(pts.length).fill(false);
  keep[0] = true;
  keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  const maxM = maxFt * 0.3048;
  while (stack.length) {
    const [i, j] = stack.pop();
    let best = 0;
    let idx = -1;
    for (let k = i + 1; k < j; k++) {
      const d = pointLineDistM(pts[k], pts[i], pts[j]);
      if (d > best) {
        best = d;
        idx = k;
      }
    }
    if (idx >= 0 && best > maxM) {
      keep[idx] = true;
      stack.push([i, idx], [idx, j]);
    }
  }
  const out = ring.filter((_, i) => keep[i]);
  if (out.length < 4) return ring;
  const first = out[0];
  const last = out[out.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) out.push([first[0], first[1]]);
  return out;
}

export function simplifyGeometry(geom, maxFt) {
  if (!geom || !geom.type) return geom;
  if (geom.type === "Polygon") {
    return { type: "Polygon", coordinates: geom.coordinates.map((ring) => simplifyRing(ring, maxFt)) };
  }
  if (geom.type === "MultiPolygon") {
    return {
      type: "MultiPolygon",
      coordinates: geom.coordinates.map((poly) => poly.map((ring) => simplifyRing(ring, maxFt))),
    };
  }
  return geom;
}

function ringsOf(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  return [];
}

function pointInRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(lat, lon, rings) {
  if (!rings.length || !pointInRing(lat, lon, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lat, lon, rings[i])) return false;
  }
  return true;
}

function distToRingNm(lat, lon, ring) {
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1];
    const b = ring[i];
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const lon2 = a[0] + (b[0] - a[0]) * t;
      const lat2 = a[1] + (b[1] - a[1]) * t;
      const d = distNM(lat, lon, lat2, lon2);
      if (d < best) best = d;
    }
  }
  return best;
}

export function distToGeometryNm(lat, lon, geom) {
  const polys = ringsOf(geom);
  if (!polys.length) return Infinity;
  for (const rings of polys) {
    if (pointInPolygon(lat, lon, rings)) return 0;
  }
  let best = Infinity;
  for (const rings of polys) {
    for (const ring of rings) {
      const d = distToRingNm(lat, lon, ring);
      if (d < best) best = d;
    }
  }
  return best;
}

function feedNowMs(payload, fallback) {
  const raw = payload && payload.now != null ? Number(payload.now) : NaN;
  if (!Number.isFinite(raw)) return fallback;
  return raw < 1e12 ? raw * 1000 : raw;
}

export function positionTimeMs(rec, payload, fallbackNow) {
  const seen = rec.seen_pos != null ? Number(rec.seen_pos) : rec.seen != null ? Number(rec.seen) : 0;
  const base = feedNowMs(payload, fallbackNow);
  const age = Number.isFinite(seen) ? seen : 0;
  return Math.round(base - age * 1000);
}

function isGround(rec) {
  return rec.alt_baro === "ground" || rec.alt_baro === "Ground";
}

function pointFromRec(rec, payload, now, source) {
  const lat = Number(rec.lat);
  const lon = Number(rec.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const hex = String(rec.hex || "")
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) return null;
  const ground = isGround(rec);
  const point = {
    t: positionTimeMs(rec, payload, now),
    lat,
    lon,
    alt_baro: ground ? "ground" : rec.alt_baro != null ? rec.alt_baro : null,
    alt_geom: rec.alt_geom != null ? rec.alt_geom : null,
    gs: rec.gs != null ? rec.gs : null,
    track: rec.track != null ? rec.track : null,
    vr: rec.baro_rate != null ? rec.baro_rate : rec.geom_rate != null ? rec.geom_rate : null,
    source: source || null,
  };
  if (rec.nic != null) point.nic = rec.nic;
  if (rec.nac_p != null) point.nac_p = rec.nac_p;
  if (rec.rc != null) point.rc = rec.rc;
  point.hex = hex;
  return point;
}

function samePosition(a, b) {
  return a && b && a.t === b.t && a.lat === b.lat && a.lon === b.lon;
}

export function createRecorder(opts) {
  const settings = opts.settings || loadRecorderSettings();
  const dataDir = opts.dataDir;
  const nowMs = opts.nowMs || Date.now;
  const fetchJson = opts.fetchJson;
  const getAircraft = opts.getAircraft;
  const getFires = opts.getFires;
  const getTfrs = opts.getTfrs;
  const rosterHexes = opts.rosterHexes ? new Set([...opts.rosterHexes].map((h) => String(h).toLowerCase())) : null;
  const pollMsOf = opts.pollMsOf;
  const perimeterUrl = opts.perimeterUrl;
  const terrainUrl = opts.terrainUrl;

  const pointsDir = join(dataDir, "points");
  const stateFile = join(dataDir, "state.json");
  const firesFile = join(dataDir, "fires.jsonl");
  const tfrsFile = join(dataDir, "tfrs.jsonl");
  const perimetersFile = join(dataDir, "perimeters.jsonl");
  const terrainFile = join(dataDir, "terrain.json");

  const mem = {
    running: false,
    writable: false,
    error: null,
    lastSave: null,
    seenToday: new Set(),
    seenDay: "",
    lastByHex: new Map(),
    lastObserved: new Map(),
    lost: new Set(),
    fires: [],
    firesKnown: false,
    perimeters: [],
    perimeterAt: 0,
    perimeterError: null,
    terrain: {},
    terrainDown: false,
    fireAt: 0,
    tfrAt: 0,
    loopTimer: null,
    sideTimer: null,
    stopped: false,
  };

  function utcDay(ms) {
    return new Date(ms).toISOString().slice(0, 10);
  }

  function markSeen(hex, ms) {
    const day = utcDay(ms);
    if (day !== mem.seenDay) {
      mem.seenDay = day;
      mem.seenToday = new Set();
    }
    mem.seenToday.add(hex);
  }

  function setError(err) {
    mem.writable = false;
    mem.error = String(err && err.message ? err.message : err);
  }

  function openStorage() {
    try {
      ensureDir(dataDir);
      ensureDir(pointsDir);
      const probe = join(dataDir, ".write-test");
      writeFileSync(probe, "ok");
      rmSync(probe);
      mem.writable = true;
      mem.error = null;
      const state = readJson(stateFile, { lastByHex: {}, lastSave: null });
      mem.lastSave = state.lastSave || null;
      for (const [hex, point] of Object.entries(state.lastByHex || {})) {
        mem.lastByHex.set(hex, point);
        mem.lastObserved.set(hex, point);
      }
      mem.terrain = readJson(terrainFile, {});
      const fireVers = readJsonl(firesFile);
      if (fireVers.length) {
        mem.fires = fireVers[fireVers.length - 1].fires || [];
        mem.firesKnown = true;
      }
      const periVers = readJsonl(perimetersFile);
      if (periVers.length) {
        const last = periVers[periVers.length - 1];
        mem.perimeters = last.perimeters || [];
        mem.perimeterAt = last.savedAt || 0;
      }
    } catch (e) {
      setError(e);
    }
  }

  function persistState() {
    if (!mem.writable) return;
    const lastByHex = {};
    for (const [hex, point] of mem.lastByHex) lastByHex[hex] = point;
    atomicWrite(stateFile, JSON.stringify({ lastSave: mem.lastSave, lastByHex }));
  }

  function savePoint(point, reason) {
    if (!mem.writable) return false;
    const prev = mem.lastByHex.get(point.hex);
    if (samePosition(prev, point)) return false;
    const row = { ...point, reason: reason || undefined };
    delete row.hex;
    try {
      appendFileSync(join(pointsDir, point.hex + ".jsonl"), JSON.stringify({ hex: point.hex, ...row }) + "\n");
      mem.lastByHex.set(point.hex, point);
      mem.lastSave = nowMs();
      persistState();
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  }

  function terrainKey(lat, lon) {
    const d = settings.terrainCacheDecimals;
    return lat.toFixed(d) + "," + lon.toFixed(d);
  }

  async function elevationFt(lat, lon) {
    const key = terrainKey(lat, lon);
    if (mem.terrain[key] != null) return mem.terrain[key];
    if (!terrainUrl || !fetchJson) return null;
    try {
      const url =
        terrainUrl +
        (terrainUrl.includes("?") ? "&" : "?") +
        "x=" +
        encodeURIComponent(lon) +
        "&y=" +
        encodeURIComponent(lat) +
        "&wkid=4326&units=Feet";
      const body = await fetchJson(url, settings.terrainTimeoutMs);
      const value = body && (body.value != null ? Number(body.value) : Number(body.elevation));
      if (!Number.isFinite(value) || value < -1500) {
        mem.terrainDown = true;
        return null;
      }
      mem.terrain[key] = value;
      mem.terrainDown = false;
      if (mem.writable) {
        try {
          atomicWrite(terrainFile, JSON.stringify(mem.terrain));
        } catch (e) {
          setError(e);
        }
      }
      return value;
    } catch {
      mem.terrainDown = true;
      return null;
    }
  }

  async function aglFt(point) {
    if (point.alt_baro === "ground") return 0;
    const elev = await elevationFt(point.lat, point.lon);
    if (elev == null) return null;
    if (point.alt_geom != null && Number.isFinite(Number(point.alt_geom))) {
      return Number(point.alt_geom) - elev;
    }
    if (point.alt_baro != null && Number.isFinite(Number(point.alt_baro))) {
      return Number(point.alt_baro) - elev;
    }
    return null;
  }

  function matchingPerimeter(irwin) {
    const id = normIrwin(irwin);
    if (!id) return null;
    return mem.perimeters.find((p) => p.irwin && p.irwin === id) || null;
  }

  function nearFire(lat, lon) {
    if (!mem.firesKnown) return true;
    for (const fire of mem.fires) {
      const peri = matchingPerimeter(fire.irwin);
      if (peri && peri.geometry) {
        if (distToGeometryNm(lat, lon, peri.geometry) <= settings.fireNearNm) return true;
      } else if (fire.la != null && fire.lo != null) {
        if (distNM(lat, lon, fire.la, fire.lo) <= settings.fireNearNm) return true;
      }
    }
    return false;
  }

  async function considerAircraft(point) {
    markSeen(point.hex, point.t);
    const prevObs = mem.lastObserved.get(point.hex);
    const prevSaved = mem.lastByHex.get(point.hex);
    mem.lastObserved.set(point.hex, point);

    const airborne = point.alt_baro !== "ground";
    const wasAirborne = prevObs ? prevObs.alt_baro !== "ground" : null;
    const transition = prevObs && wasAirborne !== airborne;
    const cameBack = mem.lost.has(point.hex);
    if (cameBack) mem.lost.delete(point.hex);

    if (point.t < prevSaved?.t) return;
    if (prevSaved && point.t === prevSaved.t) return;
    if (!prevSaved || transition || cameBack) {
      savePoint(point, cameBack ? "back" : transition ? "change" : "first");
      return;
    }

    if (!airborne) {
      const moving = Number(point.gs) > 0;
      const moved = distFt(prevSaved.lat, prevSaved.lon, point.lat, point.lon, settings.feetPerNm) >= settings.groundMoveFt;
      const parkedDue = point.t - prevSaved.t >= settings.parkedEveryMs;
      if (moving || moved || parkedDue) savePoint(point, moving ? "ground-move" : moved ? "ground-shift" : "parked");
      return;
    }

    const agl = await aglFt(point);
    const every =
      agl == null || agl < settings.airborneAglFt || nearFire(point.lat, point.lon);
    if (every || point.t - prevSaved.t >= settings.cruiseEveryMs) {
      savePoint(point, every ? "airborne-detail" : "cruise");
    }
  }

  function markLosses(seenHexes) {
    for (const [hex, point] of mem.lastObserved) {
      if (seenHexes.has(hex)) continue;
      if (mem.lost.has(hex)) continue;
      mem.lost.add(hex);
      const saved = mem.lastByHex.get(hex);
      if (!samePosition(saved, point)) savePoint(point, "lost");
    }
  }

  async function recordAircraft(body) {
    if (!body || body.stale || !body.ok || !Array.isArray(body.ac)) return;
    const now = nowMs();
    const seen = new Set();
    for (const rec of body.ac) {
      const point = pointFromRec(rec, body, now, body.source || body.feed);
      if (!point) continue;
      if (rosterHexes && !rosterHexes.has(point.hex)) continue;
      seen.add(point.hex);
      await considerAircraft(point);
    }
    markLosses(seen);
  }

  function firesFromPayload(features) {
    return (features || [])
      .filter((f) => f && f.geometry)
      .map((f) => {
        const at = f.attributes || f.properties || {};
        const irwin = at.IrwinID || at.IrwinId || at.attr_IrwinID || at.irwin || null;
        const la = f.geometry.y != null ? f.geometry.y : f.geometry.coordinates ? f.geometry.coordinates[1] : null;
        const lo = f.geometry.x != null ? f.geometry.x : f.geometry.coordinates ? f.geometry.coordinates[0] : null;
        return {
          n: at.IncidentName || at.poly_IncidentName || "Unnamed",
          irwin: irwin,
          la,
          lo,
        };
      });
  }

  function saveVersion(file, key, payload) {
    if (!mem.writable) return;
    const rows = readJsonl(file);
    const last = rows[rows.length - 1];
    const hash = hashOf(payload);
    if (last && last.hash === hash) return;
    const row = { savedAt: nowMs(), hash, [key]: payload };
    try {
      appendFileSync(file, JSON.stringify(row) + "\n");
      mem.lastSave = nowMs();
    } catch (e) {
      setError(e);
    }
  }

  async function refreshFires() {
    if (!getFires) return;
    try {
      const body = await getFires(true);
      if (!body || !body.ok || body.stale) return;
      const fires = firesFromPayload(body.features);
      mem.fires = fires;
      mem.firesKnown = true;
      saveVersion(firesFile, "fires", fires);
    } catch {
      // Keep the last saved fire list.
    }
  }

  async function refreshTfrs() {
    if (!getTfrs) return;
    try {
      const body = await getTfrs();
      if (!body || !body.ok || body.stale) return;
      saveVersion(tfrsFile, "tfrs", body.features || []);
    } catch {
      // Keep the last saved TFR list.
    }
  }

  function perimeterFromFeature(feature, fires) {
    const props = feature.properties || feature.attributes || {};
    const irwinRaw = props.poly_IRWINID || props.attr_IrwinID || props.IrwinID || "";
    const irwin = normIrwin(irwinRaw);
    const match = irwin && fires.find((f) => normIrwin(f.irwin) === irwin);
    const mapped = props.poly_PolygonDateTime || props.poly_DateCurrent || null;
    return {
      name: props.poly_IncidentName || props.attr_IncidentName || "",
      irwin: irwin || null,
      acres: props.poly_GISAcres != null ? props.poly_GISAcres : props.poly_Acres_AutoCalc,
      method: props.poly_MapMethod || "",
      mappedAt: mapped,
      matched: !!match,
      unmatched: !match,
      geometry: simplifyGeometry(feature.geometry, settings.perimeterSimplifyFt),
    };
  }

  async function refreshPerimeters() {
    if (!perimeterUrl || !fetchJson) return;
    try {
      const features = [];
      let offset = 0;
      for (let page = 0; page < 20; page++) {
        const url =
          perimeterUrl +
          (perimeterUrl.includes("?") ? "&" : "?") +
          "where=1%3D1&outFields=" +
          encodeURIComponent(
            "poly_IncidentName,poly_IRWINID,attr_IrwinID,attr_IncidentName,poly_GISAcres,poly_Acres_AutoCalc,poly_MapMethod,poly_PolygonDateTime,poly_DateCurrent",
          ) +
          "&returnGeometry=true&outSR=4326&f=geojson&resultRecordCount=" +
          settings.perimeterPageSize +
          "&resultOffset=" +
          offset;
        const body = await fetchJson(url, 30000);
        const batch = body && Array.isArray(body.features) ? body.features : null;
        if (!batch) throw new Error("no features");
        features.push(...batch);
        const more = body.exceededTransferLimit || body.properties?.exceededTransferLimit;
        if (!more || !batch.length) break;
        offset += batch.length;
      }
      const perimeters = features.filter((f) => f && f.geometry).map((f) => perimeterFromFeature(f, mem.fires));
      mem.perimeters = perimeters;
      mem.perimeterAt = nowMs();
      mem.perimeterError = null;
      const shapeKey = perimeters.map((p) => ({ irwin: p.irwin, mappedAt: p.mappedAt, geometry: p.geometry }));
      if (mem.writable) {
        const rows = readJsonl(perimetersFile);
        const last = rows[rows.length - 1];
        const hash = hashOf(shapeKey);
        if (!last || last.hash !== hash) {
          try {
            appendFileSync(
              perimetersFile,
              JSON.stringify({ savedAt: nowMs(), hash, perimeters }) + "\n",
            );
            mem.lastSave = nowMs();
          } catch (e) {
            setError(e);
          }
        }
      }
    } catch (e) {
      mem.perimeterError = e && e.message ? e.message : "perimeter service down";
    }
  }

  function rewriteJsonl(file, rows) {
    if (!mem.writable) return;
    atomicWrite(file, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
  }

  function cleanup() {
    if (!mem.writable) return;
    const cutoff = nowMs() - settings.cleanupDays * 24 * 3600 * 1000;
    try {
      if (existsSync(pointsDir)) {
        for (const name of readdirSync(pointsDir)) {
          if (!name.endsWith(".jsonl")) continue;
          const file = join(pointsDir, name);
          const keep = readJsonl(file).filter((p) => Number(p.t) >= cutoff);
          rewriteJsonl(file, keep);
        }
      }
      for (const file of [firesFile, tfrsFile, perimetersFile]) {
        const rows = readJsonl(file);
        if (!rows.length) continue;
        let active = rows[0];
        for (const row of rows) {
          if (row.savedAt <= cutoff) active = row;
          else break;
        }
        const keep = rows.filter((row) => row.savedAt >= cutoff || row === active);
        rewriteJsonl(file, keep);
      }
    } catch (e) {
      setError(e);
    }
  }

  async function aircraftTick() {
    if (mem.stopped) return;
    try {
      const body = await getAircraft();
      await recordAircraft(body);
    } catch {
      // Keep looping. A failed poll is not a saved point.
    }
  }

  async function sideTick() {
    if (mem.stopped) return;
    if (!mem.fireAt || nowMs() - mem.fireAt >= settings.fireEveryMs) {
      mem.fireAt = nowMs();
      await refreshFires();
    }
    if (!mem.tfrAt || nowMs() - mem.tfrAt >= settings.tfrEveryMs) {
      mem.tfrAt = nowMs();
      await refreshTfrs();
    }
    if (!mem.perimeterAt || nowMs() - mem.perimeterAt >= settings.perimeterEveryMs) {
      await refreshPerimeters();
    }
    cleanup();
  }

  function start() {
    if (process.env.ATV_RECORDER === "0") return;
    openStorage();
    mem.running = true;
    mem.stopped = false;
    cleanup();
    const poll = Math.max(1000, Number(pollMsOf ? pollMsOf() : 5000) || 5000);
    const loop = async () => {
      if (mem.stopped) return;
      await aircraftTick();
      mem.loopTimer = setTimeout(loop, poll);
    };
    const side = async () => {
      if (mem.stopped) return;
      await sideTick();
      mem.sideTimer = setTimeout(side, Math.min(settings.fireEveryMs, 15000));
    };
    loop();
    side();
  }

  function stop() {
    mem.stopped = true;
    mem.running = false;
    if (mem.loopTimer) clearTimeout(mem.loopTimer);
    if (mem.sideTimer) clearTimeout(mem.sideTimer);
  }

  function health() {
    return {
      running: mem.running && process.env.ATV_RECORDER !== "0",
      lastSave: mem.lastSave,
      aircraftSeenToday: mem.seenToday.size,
      diskUsedBytes: mem.writable ? dirBytes(dataDir) : 0,
      writable: mem.writable,
      error: mem.error,
      terrainDown: mem.terrainDown,
      perimeters: {
        count: mem.perimeters.length,
        ageSec: mem.perimeterAt ? Math.round((nowMs() - mem.perimeterAt) / 1000) : null,
        lastError: mem.perimeterError,
      },
    };
  }

  function readHistory(hex, from, to) {
    const file = join(pointsDir, hex + ".jsonl");
    const fromMs = from == null || from === "" ? 0 : Number.isFinite(Number(from)) ? Number(from) : Date.parse(from);
    const toMs = to == null || to === "" ? Infinity : Number.isFinite(Number(to)) ? Number(to) : Date.parse(to);
    return readJsonl(file).filter((p) => p.t >= fromMs && p.t <= toMs);
  }

  return {
    start,
    stop,
    health,
    readHistory,
    recordAircraft,
    refreshFires,
    refreshTfrs,
    refreshPerimeters,
    cleanup,
    openStorage,
    settings,
    mem,
  };
}
