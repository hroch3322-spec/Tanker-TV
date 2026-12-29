/**
 * Background recorder: roster positions, fires, TFRs, and perimeters.
 * Distances and times come from recorder-settings.json.
 * Recording runs only when ATV_RECORDER=1.
 */
import { createHash } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { fireExtras, keepFireExtras, tfrRecord } from "./fire-work.mjs";
import { extendSlowRun, slowRunFrom, slowRunStart } from "./slow-run.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SETTINGS = join(HERE, "recorder-settings.json");
const R_NM = 3440.065;

export function recorderEnabled(env = process.env) {
  return env.ATV_RECORDER === "1";
}

export function loadRecorderSettings(path = process.env.ATV_RECORDER_SETTINGS || DEFAULT_SETTINGS) {
  return JSON.parse(readFileSync(path, "utf8"));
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
  try {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return 0;
    let total = 0;
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const st = statSync(path);
      total += st.isDirectory() ? dirBytes(path) : st.size;
    }
    return total;
  } catch {
    return 0;
  }
}

const PACIFIC = "America/Los_Angeles";

/** Calendar day in Pacific time. Daylight saving is handled by the time zone. */
export function pacificDay(ms) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PACIFIC,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function addPacificDays(day, delta) {
  const [year, month, date] = day.split("-").map(Number);
  const utc = Date.UTC(year, month - 1, date + delta, 12, 0, 0);
  return pacificDay(utc);
}

function utcDay(ms) {
  return pacificDay(ms);
}

/** Compact point line. Empty fields stay blank. */
export function encodePoint(point) {
  const alt = point.alt_baro === "ground" ? "ground" : point.alt_baro == null ? "" : String(point.alt_baro);
  return [
    point.t,
    point.lat,
    point.lon,
    alt,
    point.alt_geom == null ? "" : point.alt_geom,
    point.gs == null ? "" : point.gs,
    point.track == null ? "" : point.track,
    point.vr == null ? "" : point.vr,
    point.source || "",
    point.nic == null ? "" : point.nic,
    point.nac_p == null ? "" : point.nac_p,
    point.rc == null ? "" : point.rc,
    point.squawk == null ? "" : point.squawk,
  ].join(",");
}

export function decodePoint(line, hex) {
  const raw = String(line || "").trim();
  if (!raw) return null;
  const p = raw.split(",");
  if (p.length < 4) return null;
  const t = Number(p[0]);
  const lat = Number(p[1]);
  const lon = Number(p[2]);
  if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const num = (v) => (v === "" || v == null ? null : Number(v));
  const point = {
    hex,
    t,
    lat,
    lon,
    alt_baro: p[3] === "ground" ? "ground" : p[3] === "" ? null : Number(p[3]),
    alt_geom: num(p[4]),
    gs: num(p[5]),
    track: num(p[6]),
    vr: num(p[7]),
    source: p[8] || null,
  };
  if (p[9] !== "" && p[9] != null) point.nic = Number(p[9]);
  if (p[10] !== "" && p[10] != null) point.nac_p = Number(p[10]);
  if (p[11] !== "" && p[11] != null) point.rc = Number(p[11]);
  if (p[12] !== "" && p[12] != null) point.squawk = String(p[12]);
  return point;
}

function readPointFile(file, hex) {
  const result = readPointFileResult(file, hex);
  return result.ok ? result.points : [];
}

function readPointFileResult(file, hex) {
  if (!existsSync(file)) return { ok: true, points: [] };
  try {
    let text;
    if (file.endsWith(".gz") || file.endsWith(".gz.tmp")) text = gunzipSync(readFileSync(file)).toString("utf8");
    else text = readFileSync(file, "utf8");
    const lines = text.split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    else if (!file.endsWith(".gz") && !file.endsWith(".gz.tmp") && lines.length) lines.pop();
    return { ok: true, points: lines.map((line) => decodePoint(line, hex)).filter(Boolean) };
  } catch (e) {
    return { ok: false, points: [], error: e };
  }
}

function fileEndsWithNewline(file) {
  if (!existsSync(file) || file.endsWith(".gz")) return true;
  const size = statSync(file).size;
  if (!size) return true;
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(1);
    readSync(fd, buf, 0, 1, size - 1);
    return buf[0] === 10;
  } finally {
    closeSync(fd);
  }
}

function repairTail(file) {
  try {
    if (!existsSync(file) || file.endsWith(".gz") || file.endsWith(".bad")) return;
    if (fileEndsWithNewline(file)) return;
    const buf = readFileSync(file);
    const last = buf.lastIndexOf(10);
    writeFileSync(file, last >= 0 ? buf.subarray(0, last + 1) : Buffer.alloc(0));
  } catch {
    // A repair must never throw into the save path.
  }
}

function pointKey(point) {
  return point.t + "," + point.lat + "," + point.lon;
}

function mergePoints(lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const point of list) {
      const key = pointKey(point);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(point);
    }
  }
  out.sort((a, b) => a.t - b.t || a.lat - b.lat || a.lon - b.lon);
  return out;
}

function readEvents(file) {
  if (!existsSync(file)) return [];
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] !== "") {
    // Drop a crash-torn last line.
  }
  const complete = text.endsWith("\n") ? lines.filter(Boolean) : lines.slice(0, -1).filter(Boolean);
  const rows = [];
  for (const line of complete) {
    try {
      rows.push(JSON.parse(line));
    } catch {
      // Skip a bad line.
    }
  }
  return rows;
}

export function replayActive(events, atMs) {
  const active = new Map();
  for (const ev of events) {
    if (!ev || ev.t > atMs) break;
    if (ev.op === "remove") active.delete(ev.id);
    else if (ev.op === "upsert") active.set(ev.id, ev.data);
  }
  return [...active.values()];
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
    for (let s = 0; s <= 8; s++) {
      const t = s / 8;
      const d = distNM(lat, lon, a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t);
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
    for (const ring of rings) best = Math.min(best, distToRingNm(lat, lon, ring));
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
    hex,
  };
  if (rec.nic != null) point.nic = rec.nic;
  if (rec.nac_p != null) point.nac_p = rec.nac_p;
  if (rec.rc != null) point.rc = rec.rc;
  if (rec.squawk != null && rec.squawk !== "") point.squawk = String(rec.squawk);
  return point;
}

function sameLatLon(a, b) {
  return a && b && a.lat === b.lat && a.lon === b.lon;
}

export function createRecorder(opts) {
  const settings = opts.settings || loadRecorderSettings();
  const setting = (name, fallback) => (settings[name] == null ? fallback : settings[name]);
  const slowRules = { parkMaxKt: setting("parkMaxKt", 40) };
  const dataDir = opts.dataDir;
  const nowMs = opts.nowMs || Date.now;
  const fetchJson = opts.fetchJson;
  const getAircraft = opts.getAircraft;
  const getFires = opts.getFires;
  const getTfrs = opts.getTfrs;
  const rosterHexes = opts.rosterHexes ? new Set([...opts.rosterHexes].map((h) => String(h).toLowerCase())) : null;
  const pollMsOf = opts.pollMsOf;
  const perimeterUrl = opts.perimeterUrl;

  const pointsDir = join(dataDir, "points");
  const stateFile = join(dataDir, "state.json");
  const firesFile = join(dataDir, "fires.jsonl");
  const tfrsFile = join(dataDir, "tfrs.jsonl");
  const perimetersFile = join(dataDir, "perimeters.jsonl");

  const mem = {
    running: false,
    writable: false,
    error: null,
    errorSince: null,
    lostPoints: 0,
    lastSave: null,
    seenToday: new Set(),
    seenDay: "",
    lastByHex: new Map(),
    lastObserved: new Map(),
    slowRuns: new Map(),
    lost: new Set(),
    fires: new Map(),
    tfrs: new Map(),
    perimeters: new Map(),
    fireHash: new Map(),
    tfrHash: new Map(),
    periHash: new Map(),
    perimeterAt: 0,
    perimeterNextTry: 0,
    perimeterError: null,
    fireAt: 0,
    tfrAt: 0,
    cleanupAt: 0,
    stateAt: 0,
    pending: [],
    compressRetry: new Map(),
    badArchives: [],
    futureSkipped: 0,
    pollStarts: [],
    loopTimer: null,
    sideTimer: null,
    pollBusy: false,
    stopped: true,
    nextPollAt: 0,
  };

  function markSeen(hex, ms) {
    const day = utcDay(ms);
    if (day !== mem.seenDay) {
      mem.seenDay = day;
      mem.seenToday = new Set();
    }
    mem.seenToday.add(hex);
  }

  function noteError(err) {
    const msg = String(err && err.message ? err.message : err);
    if (!mem.error) mem.errorSince = nowMs();
    mem.error = msg;
    mem.writable = false;
  }

  function noteSoftError(err) {
    const msg = String(err && err.message ? err.message : err);
    if (!mem.error) mem.errorSince = nowMs();
    mem.error = msg;
  }

  function clearError() {
    mem.error = null;
    mem.errorSince = null;
    mem.writable = true;
  }

  function pointPath(hex, day) {
    return join(pointsDir, hex, day + ".pts");
  }

  function openStorage() {
    try {
      ensureDir(dataDir);
      ensureDir(pointsDir);
      const probe = join(dataDir, ".write-test");
      writeFileSync(probe, "ok");
      rmSync(probe);
      repairAllTails();
      loadStateAndFiles();
      clearError();
    } catch (e) {
      noteError(e);
    }
  }

  function repairAllTails() {
    if (!existsSync(pointsDir)) return;
    for (const hex of readdirSync(pointsDir)) {
      const dir = join(pointsDir, hex);
      if (!statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        if (name.endsWith(".pts")) repairTail(join(dir, name));
      }
    }
    for (const file of [firesFile, tfrsFile, perimetersFile]) repairTail(file);
  }

  function loadStateAndFiles() {
    mem.fires = new Map();
    mem.tfrs = new Map();
    mem.perimeters = new Map();
    mem.fireHash = new Map();
    mem.tfrHash = new Map();
    mem.periHash = new Map();
    for (const ev of readEvents(firesFile)) applyEvent(mem.fires, mem.fireHash, ev);
    for (const ev of readEvents(tfrsFile)) applyEvent(mem.tfrs, mem.tfrHash, ev);
    for (const ev of readEvents(perimetersFile)) applyEvent(mem.perimeters, mem.periHash, ev);
    let state = { lastByHex: {}, lastSave: null };
    try {
      if (existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, "utf8"));
    } catch {
      state = { lastByHex: {}, lastSave: null };
    }
    mem.lastSave = state.lastSave || null;
    for (const [hex, point] of Object.entries(state.lastByHex || {})) {
      if (!point || point.t > nowMs() + settings.futureSlackMs) continue;
      mem.lastByHex.set(hex, point);
      mem.lastObserved.set(hex, point);
      const saved = state.slowRuns && state.slowRuns[hex];
      if (Array.isArray(saved) && saved.length && saved.every((spot) => Array.isArray(spot) && spot[0] && spot[1])) mem.slowRuns.set(hex, saved);
    }
    if (existsSync(pointsDir)) {
      for (const hex of readdirSync(pointsDir)) {
        const dir = join(pointsDir, hex);
        if (!statSync(dir).isDirectory()) continue;
        const days = readdirSync(dir)
          .filter((n) => n.endsWith(".pts") || n.endsWith(".pts.gz"))
          .sort()
          .reverse();
        let last = null;
        let tail = [];
        let at = 0;
        for (; at < days.length; at++) {
          const rows = readPointFile(join(dir, days[at]), hex);
          const point = rows[rows.length - 1];
          if (point) {
            last = point;
            tail = rows;
            break;
          }
        }
        if (!last || last.t > nowMs() + settings.futureSlackMs) continue;
        const prev = mem.lastByHex.get(hex);
        if (!prev || last.t >= prev.t) {
          mem.lastByHex.set(hex, last);
          mem.lastObserved.set(hex, last);
          const kept = mem.slowRuns.get(hex);
          let run = slowRunFrom(tail, slowRules);
          if (run && slowRunStart(tail, slowRules) === 0) {
            if (kept && kept[0][0].t < run[0][0].t) run = slowRunFrom(tail, slowRules, kept);
            else if (at + 1 < days.length && last.alt_baro !== "ground") {
              const before = slowRunFrom(readPointFile(join(dir, days[at + 1]), hex), slowRules);
              if (before) run = slowRunFrom(tail, slowRules, before);
            }
          } else if (run && kept && kept[0][0].t > run[0][0].t) {
            // A fast point seen only in memory ended the stretch after the files say it began.
            run = slowRunFrom(tail.filter((p) => p.t >= kept[0][0].t), slowRules, kept);
          }
          if (run) mem.slowRuns.set(hex, run);
          else mem.slowRuns.delete(hex);
        }
      }
    }
  }

  function applyEvent(map, hashes, ev) {
    if (!ev || !ev.id) return;
    if (ev.op === "remove") {
      map.delete(ev.id);
      hashes.delete(ev.id);
    } else if (ev.op === "upsert") {
      map.set(ev.id, ev.data);
      hashes.set(ev.id, ev.hash || hashOf(ev.data));
    }
  }

  function persistState() {
    if (!mem.writable) return;
    const lastByHex = {};
    for (const [hex, point] of mem.lastByHex) lastByHex[hex] = point;
    try {
      const slowRuns = {};
      for (const [hex, run] of mem.slowRuns) slowRuns[hex] = run;
      atomicWrite(stateFile, JSON.stringify({ lastSave: mem.lastSave, lastByHex, slowRuns }));
      mem.stateAt = nowMs();
    } catch (e) {
      noteError(e);
    }
  }

  function queueWrite(item) {
    mem.pending.push({ ...item, queuedAt: nowMs() });
  }

  function dropExpiredPending() {
    const cutoff = nowMs() - settings.memoryHoldMs;
    const keep = [];
    for (const item of mem.pending) {
      if (item.queuedAt < cutoff) {
        if (item.kind === "point") mem.lostPoints += 1;
      } else keep.push(item);
    }
    mem.pending = keep;
  }

  function writeItem(item) {
    if (item.kind === "point") {
      const point = item.point;
      const day = pacificDay(point.t);
      const dir = join(pointsDir, point.hex);
      ensureDir(dir);
      const file = pointPath(point.hex, day);
      if (existsSync(file) && !fileEndsWithNewline(file)) repairTail(file);
      appendFileSync(file, encodePoint(point) + "\n");
      return;
    }
    if (existsSync(item.file) && !fileEndsWithNewline(item.file)) repairTail(item.file);
    appendFileSync(item.file, JSON.stringify(item.event) + "\n");
  }

  function flushPending() {
    dropExpiredPending();
    if (!mem.pending.length) {
      if (!mem.writable) {
        try {
          ensureDir(dataDir);
          ensureDir(pointsDir);
          const probe = join(dataDir, ".write-test");
          writeFileSync(probe, "ok");
          rmSync(probe);
          clearError();
        } catch (e) {
          noteError(e);
          return;
        }
      }
      return;
    }
    const left = [];
    let failed = false;
    for (const item of mem.pending) {
      if (failed) {
        left.push(item);
        continue;
      }
      try {
        writeItem(item);
        mem.lastSave = nowMs();
        clearError();
      } catch (e) {
        noteError(e);
        left.push(item);
        failed = true;
      }
    }
    mem.pending = left;
  }

  function savePoint(point) {
    mem.lastByHex.set(point.hex, point);
    const item = { kind: "point", point };
    try {
      if (!mem.writable) throw new Error(mem.error || "storage not writable");
      writeItem(item);
      mem.lastSave = nowMs();
      if (mem.pending.length) flushPending();
      return true;
    } catch (e) {
      noteError(e);
      queueWrite(item);
      dropExpiredPending();
      try {
        repairTail(pointPath(point.hex, pacificDay(point.t)));
      } catch {
        // Queue already holds the point.
      }
      return false;
    }
  }

  function isRepeat(prev, point) {
    if (!prev) return false;
    if (!sameLatLon(prev, point)) return false;
    return Math.abs(point.t - prev.t) <= settings.repeatWindowMs;
  }

  function considerAircraft(point) {
    markSeen(point.hex, point.t);
    const prevObs = mem.lastObserved.get(point.hex);
    const prevSaved = mem.lastByHex.get(point.hex);
    mem.lastObserved.set(point.hex, point);

    const airborne = point.alt_baro !== "ground";
    const wasAirborne = prevObs ? prevObs.alt_baro !== "ground" : null;
    const transition = prevObs && wasAirborne !== airborne;
    const cameBack = mem.lost.has(point.hex);
    if (cameBack) mem.lost.delete(point.hex);

    if ((prevSaved && point.t < prevSaved.t) || (prevObs && point.t < prevObs.t)) {
      if (prevObs) mem.lastObserved.set(point.hex, prevObs);
      if (cameBack) mem.lost.add(point.hex);
      return;
    }
    const run = extendSlowRun(mem.slowRuns.get(point.hex), point, slowRules);
    if (run) mem.slowRuns.set(point.hex, run);
    else mem.slowRuns.delete(point.hex);
    if (isRepeat(prevSaved, point) && !transition) return;
    if (!prevSaved || transition || cameBack) {
      savePoint(point);
      return;
    }
    if (airborne) {
      savePoint(point);
      return;
    }
    const moving = Number(point.gs) > 0;
    const moved = distFt(prevSaved.lat, prevSaved.lon, point.lat, point.lon, settings.feetPerNm) >= settings.groundMoveFt;
    const parkedDue = point.t - prevSaved.t >= settings.parkedEveryMs;
    if (moving || moved || parkedDue) savePoint(point);
  }

  function markLosses(seenHexes) {
    for (const [hex, point] of mem.lastObserved) {
      if (seenHexes.has(hex)) continue;
      if (mem.lost.has(hex)) continue;
      mem.lost.add(hex);
      const saved = mem.lastByHex.get(hex);
      if (!isRepeat(saved, point) && (!saved || point.t >= saved.t)) savePoint(point);
    }
  }

  function recordAircraft(body) {
    if (!body || body.stale || !body.ok || !Array.isArray(body.ac)) return;
    flushPending();
    const now = nowMs();
    // A group the feed failed to answer says nothing about those aircraft.
    const seen = new Set(Array.isArray(body.staleHexes) ? body.staleHexes : []);
    for (const rec of body.ac) {
      if (rec?.stale) continue;
      const point = pointFromRec(rec, body, now, body.source || body.feed);
      if (!point) continue;
      if (point.t > now + settings.futureSlackMs) {
        mem.futureSkipped += 1;
        continue;
      }
      if (rosterHexes && !rosterHexes.has(point.hex)) continue;
      seen.add(point.hex);
      considerAircraft(point);
    }
    markLosses(seen);
  }

  function fireFromFeature(f) {
    const at = f.attributes || f.properties || {};
    const irwin = at.IrwinID || at.IrwinId || at.attr_IrwinID || at.irwin || null;
    const la = f.geometry.y != null ? f.geometry.y : f.geometry.coordinates ? f.geometry.coordinates[1] : null;
    const lo = f.geometry.x != null ? f.geometry.x : f.geometry.coordinates ? f.geometry.coordinates[0] : null;
    const data = {
      n: at.IncidentName || at.poly_IncidentName || "Unnamed",
      irwin,
      la,
      lo,
      ...fireExtras(at),
    };
    const id = normIrwin(irwin) || "fire:" + hashOf([data.n, la, lo]).slice(0, 16);
    return { id, data };
  }

  function tfrId(feature) {
    const p = feature.properties || {};
    return String(p.notam || p.NOTAM_KEY || hashOf(feature.geometry).slice(0, 16));
  }

  function appendEvent(file, map, hashes, id, data) {
    const hash = data == null ? null : hashOf(data);
    const prev = hashes.get(id) || null;
    if (data == null) {
      if (!map.has(id)) return;
      map.delete(id);
      hashes.delete(id);
    } else {
      if (prev === hash) return;
      map.set(id, data);
      hashes.set(id, hash);
    }
    const event = { t: nowMs(), op: data == null ? "remove" : "upsert", id, hash, data };
    const item = { kind: "event", file, event };
    try {
      if (!mem.writable) throw new Error(mem.error || "storage not writable");
      writeItem(item);
      mem.lastSave = nowMs();
    } catch (e) {
      noteError(e);
      queueWrite(item);
      repairTail(file);
    }
  }

  function syncMap(file, map, hashes, next) {
    const seen = new Set();
    for (const row of next) {
      seen.add(row.id);
      appendEvent(file, map, hashes, row.id, row.data);
    }
    for (const id of [...map.keys()]) {
      if (!seen.has(id)) appendEvent(file, map, hashes, id, null);
    }
  }

  async function refreshFires() {
    if (!getFires) return;
    try {
      const body = await getFires(true);
      if (!body || !body.ok || body.stale) return;
      const next = (body.features || []).filter((f) => f && f.geometry).map(fireFromFeature);
      if (body.shortFields) for (const row of next) keepFireExtras(row.data, mem.fires.get(row.id));
      syncMap(firesFile, mem.fires, mem.fireHash, next);
    } catch {
      // Keep the last saved fires.
    }
  }

  async function refreshTfrs() {
    if (!getTfrs) return;
    try {
      const body = await getTfrs();
      if (!body || !body.ok || body.stale) return;
      const groups = new Map();
      for (const feature of body.features || []) {
        const id = tfrId(feature);
        if (!groups.has(id)) groups.set(id, { id, data: { notam: id, areas: [] } });
        const purpose = body.purposes?.[id];
        groups.get(id).data.areas.push(purpose ? { ...feature, properties: { ...feature.properties, purpose } } : feature);
      }
      for (const group of groups.values()) {
        tfrRecord(group.data, mem.tfrs.get(group.id));
        group.data.areas.sort((a, b) => hashOf(a).localeCompare(hashOf(b)));
      }
      syncMap(tfrsFile, mem.tfrs, mem.tfrHash, [...groups.values()]);
    } catch {
      // Keep the last saved TFRs.
    }
  }

  function perimeterFromFeature(feature) {
    const props = feature.properties || feature.attributes || {};
    const irwinRaw = props.poly_IRWINID || props.attr_IrwinID || props.IrwinID || "";
    const irwin = normIrwin(irwinRaw);
    const match = irwin && [...mem.fires.values()].some((f) => normIrwin(f.irwin) === irwin);
    const mapped = props.poly_PolygonDateTime || props.poly_DateCurrent || null;
    const data = {
      name: props.poly_IncidentName || props.attr_IncidentName || "",
      irwin: irwin || null,
      acres: props.poly_GISAcres != null ? props.poly_GISAcres : props.poly_Acres_AutoCalc,
      method: props.poly_MapMethod || "",
      mappedAt: mapped,
      matched: !!match,
      unmatched: !match,
      geometry: simplifyGeometry(feature.geometry, settings.perimeterSimplifyFt),
    };
    const id = irwin || "peri:" + hashOf([data.name, data.geometry]).slice(0, 16);
    return { id, data };
  }

  async function refreshPerimeters() {
    if (!perimeterUrl || !fetchJson) return;
    const now = nowMs();
    if (mem.perimeterNextTry && now < mem.perimeterNextTry) return;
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
      const groups = new Map();
      for (const feature of features.filter((f) => f && f.geometry)) {
        const row = perimeterFromFeature(feature);
        if (!groups.has(row.id)) {
          groups.set(row.id, { id: row.id, data: { ...row.data, parts: [] } });
        }
        const group = groups.get(row.id);
        group.data.parts.push(row.data);
        if (row.data.mappedAt != null && (group.data.mappedAt == null || row.data.mappedAt > group.data.mappedAt)) {
          group.data.mappedAt = row.data.mappedAt;
        }
      }
      for (const group of groups.values()) {
        group.data.parts.sort((a, b) => hashOf(a.geometry).localeCompare(hashOf(b.geometry)));
        group.data.geometry = group.data.parts[0]?.geometry || null;
      }
      syncMap(perimetersFile, mem.perimeters, mem.periHash, [...groups.values()]);
      mem.perimeterAt = nowMs();
      mem.perimeterError = null;
      mem.perimeterNextTry = nowMs() + settings.perimeterEveryMs;
    } catch (e) {
      mem.perimeterError = e && e.message ? e.message : "perimeter service down";
      mem.perimeterNextTry = nowMs() + settings.perimeterRetryMs;
    }
  }

  function finishedDayFiles() {
    const out = [];
    if (!existsSync(pointsDir)) return out;
    const today = pacificDay(nowMs());
    for (const hex of readdirSync(pointsDir)) {
      const dir = join(pointsDir, hex);
      if (!statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        if (!name.endsWith(".pts")) continue;
        const day = name.slice(0, 10);
        if (day >= today) continue;
        const file = join(dir, name);
        const retryAt = mem.compressRetry.get(file) || 0;
        if (retryAt && nowMs() < retryAt) continue;
        out.push({ hex, day, file });
      }
    }
    return out;
  }

  function compressOneDay(item) {
    const file = item.file;
    const gz = file + ".gz";
    if (existsSync(file)) repairTail(file);
    if (existsSync(gz)) {
      const archived = readPointFileResult(gz, item.hex);
      if (!archived.ok) {
        renameSync(gz, gz + ".bad");
        if (!mem.badArchives.includes(gz + ".bad")) mem.badArchives.push(gz + ".bad");
        throw new Error("damaged archive " + gz);
      }
    }
    const merged = mergePoints([readPointFile(gz, item.hex), readPointFile(file, item.hex)]);
    const text = merged.map((point) => encodePoint(point)).join("\n") + (merged.length ? "\n" : "");
    const tmp = gz + ".tmp";
    writeFileSync(tmp, gzipSync(Buffer.from(text, "utf8")));
    if (opts.onCompressStep) opts.onCompressStep("wrote-temp", item);
    const back = readPointFile(tmp, item.hex);
    if (back.length !== merged.length) throw new Error("compressed point count did not match");
    if (opts.onCompressStep) opts.onCompressStep("verified", item);
    renameSync(tmp, gz);
    if (opts.onCompressStep) opts.onCompressStep("renamed", item);
    if (existsSync(file)) rmSync(file);
    if (opts.onCompressStep) opts.onCompressStep("deleted-pts", item);
  }

  function compressNextFinishedDay() {
    const next = finishedDayFiles()[0];
    if (!next) return false;
    try {
      compressOneDay(next);
      mem.compressRetry.delete(next.file);
      return true;
    } catch (e) {
      noteSoftError(e);
      mem.compressRetry.set(next.file, nowMs() + settings.compressRetryMs);
      return false;
    }
  }

  function cleanup() {
    const now = nowMs();
    if (mem.cleanupAt && now - mem.cleanupAt < settings.cleanupEveryMs) return;
    mem.cleanupAt = now;
    if (!mem.writable && !existsSync(dataDir)) return;
    try {
      const cutoffDay = addPacificDays(pacificDay(now), -settings.retainDays);
      if (existsSync(pointsDir)) {
        for (const hex of readdirSync(pointsDir)) {
          const dir = join(pointsDir, hex);
          if (!statSync(dir).isDirectory()) continue;
          for (const name of readdirSync(dir)) {
            const day = name.slice(0, 10);
            if (day < cutoffDay) rmSync(join(dir, name));
            else if (name.endsWith(".bad") && day < cutoffDay) rmSync(join(dir, name));
          }
        }
      }
      compactEvents("fires", firesFile, mem.fires, mem.fireHash, now);
      compactEvents("tfrs", tfrsFile, mem.tfrs, mem.tfrHash, now);
      compactEvents("perimeters", perimetersFile, mem.perimeters, mem.periHash, now);
      dropOldArchives(now);
    } catch (e) {
      noteError(e);
    }
  }

  function archiveDir(kind) {
    return join(dataDir, "archives", kind);
  }

  function archivePath(kind, day) {
    return join(archiveDir(kind), day + ".jsonl.gz");
  }

  function snapshotPath(kind, day) {
    return join(archiveDir(kind), day + ".snap.gz");
  }

  function readGzipJsonl(file) {
    const text = gunzipSync(readFileSync(file)).toString("utf8");
    return text
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  function noteArchiveOpen() {
    mem.archiveOpens = (mem.archiveOpens || 0) + 1;
  }

  function readArchiveDay(kind, day) {
    const file = archivePath(kind, day);
    if (!existsSync(file)) return { ok: true, events: [] };
    noteArchiveOpen();
    try {
      return { ok: true, events: readGzipJsonl(file) };
    } catch (e) {
      quarantineBad(file);
      noteSoftError(e);
      return { ok: false, events: [] };
    }
  }

  function eventKey(ev) {
    return JSON.stringify(ev);
  }

  function writeGzipFile(file, text) {
    ensureDir(dirname(file));
    const tmp = file + ".tmp";
    writeFileSync(tmp, gzipSync(text));
    const check = gunzipSync(readFileSync(tmp)).toString("utf8");
    if (check !== text) throw new Error("archive verify failed");
    renameSync(tmp, file);
  }

  function writeArchiveDay(kind, day, events) {
    const text = events.map((ev) => JSON.stringify(ev)).join("\n") + (events.length ? "\n" : "");
    writeGzipFile(archivePath(kind, day), text);
  }

  function snapshotDays(kind) {
    const dir = archiveDir(kind);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith(".snap.gz"))
      .map((name) => name.slice(0, 10))
      .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
      .sort();
  }

  function readSnapshot(kind, day) {
    const file = snapshotPath(kind, day);
    if (!existsSync(file)) return { ok: true, missing: true, rows: null };
    noteArchiveOpen();
    try {
      const rows = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
      if (!Array.isArray(rows)) throw new Error("bad snapshot");
      return { ok: true, missing: false, rows };
    } catch (e) {
      quarantineBad(file);
      noteSoftError(e);
      return { ok: false, missing: false, rows: null };
    }
  }

  function archiveDays(kind) {
    const dir = archiveDir(kind);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith(".jsonl.gz") && !name.endsWith(".bad"))
      .map((name) => name.slice(0, 10))
      .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
      .sort();
  }

  function throughPath(kind) {
    return join(archiveDir(kind), "through.json");
  }

  function readThrough(kind) {
    try {
      const raw = JSON.parse(readFileSync(throughPath(kind), "utf8"));
      return Number(raw.t) || 0;
    } catch {
      return 0;
    }
  }

  function writeThrough(kind, t) {
    ensureDir(archiveDir(kind));
    atomicWrite(throughPath(kind), JSON.stringify({ t }));
  }

  function closestGoodSnapshot(kind, beforeDay) {
    const days = snapshotDays(kind).filter((day) => day < beforeDay).reverse();
    for (const day of days) {
      const snap = readSnapshot(kind, day);
      if (snap.ok && !snap.missing) return { day, rows: snap.rows };
    }
    return null;
  }

  function rebuildSnapshots(kind, fromDay) {
    const good = closestGoodSnapshot(kind, fromDay);
    const active = activeMapFrom(good ? good.rows : []);
    const days = archiveDays(kind).filter((day) => day >= (good ? addPacificDays(good.day, 1) : fromDay));
    for (const day of days) {
      const read = readArchiveDay(kind, day);
      if (read.ok) {
        for (const ev of read.events) {
          if (ev.op === "remove") active.delete(ev.id);
          else if (ev.op === "upsert") active.set(ev.id, ev);
        }
      }
      writeSnapshot(kind, day, [...active.values()]);
    }
  }

  function snapshotsNeedRepair(kind) {
    for (const day of archiveDays(kind)) {
      if (!existsSync(snapshotPath(kind, day))) return day;
    }
    return null;
  }

  function writeSnapshot(kind, day, active) {
    writeGzipFile(snapshotPath(kind, day), JSON.stringify(active));
  }

  function activeMapFrom(rows) {
    const active = new Map();
    for (const ev of rows || []) {
      if (!ev || !ev.id) continue;
      if (ev.op === "remove") active.delete(ev.id);
      else if (ev.op === "upsert") active.set(ev.id, ev);
    }
    return active;
  }

  function archiveOldEvents(kind, events) {
    const byDay = new Map();
    for (const ev of events) {
      const day = pacificDay(ev.t);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(ev);
    }
    for (const [day, rows] of byDay) {
      if (opts.onArchiveStep) opts.onArchiveStep("read", { kind, day });
      const existing = readArchiveDay(kind, day);
      const base = existing.ok ? existing.events : [];
      const seen = new Set(base.map(eventKey));
      const fresh = [];
      for (const ev of rows) {
        const key = eventKey(ev);
        if (seen.has(key)) continue;
        seen.add(key);
        fresh.push(ev);
      }
      const snap = readSnapshot(kind, day);
      const snapReady = snap.ok && !snap.missing;
      if (!fresh.length && existing.ok && snapReady) continue;
      const merged = base.concat(fresh).sort((a, b) => a.t - b.t);
      if (fresh.length || !existing.ok) {
        if (opts.onArchiveStep) opts.onArchiveStep("write", { kind, day });
        writeArchiveDay(kind, day, merged);
        if (opts.onArchiveStep) opts.onArchiveStep("verified", { kind, day });
      }
      const prev = closestGoodSnapshot(kind, day);
      const active = activeMapFrom(prev ? prev.rows : []);
      for (const ev of merged) {
        if (ev.op === "remove") active.delete(ev.id);
        else if (ev.op === "upsert") active.set(ev.id, ev);
      }
      writeSnapshot(kind, day, [...active.values()]);
      if (opts.onArchiveStep) opts.onArchiveStep("snapshot", { kind, day });
      const later = archiveDays(kind).filter((d) => d > day);
      if (later.length) rebuildSnapshots(kind, later[0]);
    }
    const missing = snapshotsNeedRepair(kind);
    if (missing) rebuildSnapshots(kind, missing);
    return true;
  }

  function dropOldArchives(now) {
    const cutoff = addPacificDays(pacificDay(now), -setting("archiveRetainDays", settings.retainDays));
    const root = join(dataDir, "archives");
    if (!existsSync(root)) return;
    for (const kind of readdirSync(root)) {
      const dir = join(root, kind);
      if (!statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        const day = name.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < cutoff) rmSync(join(dir, name));
      }
    }
  }

  function compactEvents(kind, file, map, hashes, now) {
    if (!existsSync(file)) return;
    try {
      const cutoff = now - setting("eventLiveDays", 8) * 24 * 3600 * 1000;
      const events = readEvents(file);
      const before = events.filter((ev) => ev.t < cutoff);
      const after = events.filter((ev) => ev.t >= cutoff);
      const through = readThrough(kind);
      const pending = before.filter((ev) => ev.t > through);
      if (pending.length) {
        archiveOldEvents(kind, pending);
        writeThrough(kind, cutoff - 1);
      }
      if (opts.onArchiveStep) opts.onArchiveStep("archived", { kind });
      const kept = [];
      const live = new Map();
      for (const ev of before) {
        if (ev.op === "remove") live.delete(ev.id);
        else live.set(ev.id, ev);
      }
      for (const ev of live.values()) kept.push(ev);
      kept.push(...after);
      const next = kept.map((ev) => JSON.stringify(ev)).join("\n") + (kept.length ? "\n" : "");
      const prev = readFileSync(file, "utf8");
      if (next !== prev) atomicWrite(file, next);
      if (opts.onArchiveStep) opts.onArchiveStep("live-rewritten", { kind });
    } catch (e) {
      noteSoftError(e);
    }
    void map;
    void hashes;
  }

  function diskInfo() {
    const every = setting("diskCheckEveryMs", 600000);
    if (mem.disk && mem.diskAt && nowMs() - mem.diskAt < every) return mem.disk;
    try {
      const st = statfsSync(dataDir);
      const total = Number(st.blocks) * Number(st.bsize);
      const free = Number(st.bavail) * Number(st.bsize);
      const usedPct = total ? Math.round(((total - free) / total) * 1000) / 10 : null;
      mem.disk = {
        diskUsedBytes: existsSync(dataDir) ? dirBytes(dataDir) : 0,
        diskTotalBytes: total,
        diskFreeBytes: free,
        diskUsedPercent: usedPct,
        diskWarning: usedPct != null && usedPct >= settings.diskWarnPercent,
      };
    } catch {
      mem.disk = {
        diskUsedBytes: existsSync(dataDir) ? dirBytes(dataDir) : 0,
        diskTotalBytes: null,
        diskFreeBytes: null,
        diskUsedPercent: null,
        diskWarning: false,
      };
    }
    mem.diskAt = nowMs();
    return mem.disk;
  }

  function pointFileSummary() {
    const every = setting("diskCheckEveryMs", 600000);
    if (mem.fileSummary && mem.fileSummaryAt && nowMs() - mem.fileSummaryAt < every) return mem.fileSummary;
    let oldestDay = null;
    let dayFileCount = 0;
    try {
      if (!existsSync(pointsDir)) return { oldestDay, dayFileCount };
      for (const hex of readdirSync(pointsDir)) {
        const dir = join(pointsDir, hex);
        if (!statSync(dir).isDirectory()) continue;
        for (const name of readdirSync(dir)) {
          if (!name.endsWith(".pts") && !name.endsWith(".pts.gz")) continue;
          dayFileCount += 1;
          const day = name.slice(0, 10);
          if (!oldestDay || day < oldestDay) oldestDay = day;
        }
      }
    } catch (e) {
      noteSoftError(e);
    }
    mem.fileSummary = { oldestDay, dayFileCount };
    mem.fileSummaryAt = nowMs();
    return mem.fileSummary;
  }

  async function aircraftTick() {
    if (mem.stopped) return null;
    try {
      const body = await getAircraft();
      recordAircraft(body);
      return body;
    } catch {
      // Keep looping. A failed poll is not a saved point.
      return null;
    }
  }

  async function sideTick() {
    if (mem.stopped) return;
    flushPending();
    if (!mem.fireAt || nowMs() - mem.fireAt >= settings.fireEveryMs) {
      mem.fireAt = nowMs();
      await refreshFires();
    }
    if (!mem.tfrAt || nowMs() - mem.tfrAt >= settings.tfrEveryMs) {
      mem.tfrAt = nowMs();
      await refreshTfrs();
    }
    await refreshPerimeters();
    cleanup();
    try {
      compressNextFinishedDay();
    } catch (e) {
      noteSoftError(e);
    }
    if (!mem.stateAt || nowMs() - mem.stateAt >= settings.stateEveryMs) persistState();
  }

  function start() {
    if (!recorderEnabled()) return;
    openStorage();
    mem.running = true;
    mem.stopped = false;
    cleanup();
    const poll = Math.max(1000, Number(pollMsOf ? pollMsOf() : 5000) || 5000);
    let lastPollStart = 0;
    const arm = (ms) => {
      if (mem.loopTimer) clearTimeout(mem.loopTimer);
      mem.loopTimer = setTimeout(loop, ms);
    };
    const loop = () => {
      if (mem.stopped) return;
      const now = Date.now();
      if (mem.pollBusy) {
        arm(100);
        return;
      }
      if (lastPollStart && now - lastPollStart < poll) {
        arm(poll - (now - lastPollStart));
        return;
      }
      lastPollStart = now;
      mem.pollStarts.push(now);
      if (mem.pollStarts.length > 200) mem.pollStarts.shift();
      mem.pollBusy = true;
      aircraftTick()
        .then((body) => {
          mem.pollBusy = false;
          if (body && body.cached && !mem.stopped) {
            // This slot did not fetch. Do not treat it as the start of the next wait.
            lastPollStart = 0;
            arm(100);
          } else if (!mem.stopped) {
            // Start a little after the poll interval so the feed cache has expired.
            arm(Math.max(0, poll + 150 - (Date.now() - lastPollStart)));
          }
        })
        .catch(() => {
          mem.pollBusy = false;
          if (!mem.stopped) arm(poll);
        });
    };
    const side = () => {
      if (mem.stopped) return;
      sideTick()
        .catch((e) => {
          noteSoftError(e);
        })
        .finally(() => {
          if (!mem.stopped) mem.sideTimer = setTimeout(side, 1000);
        });
    };
    loop();
    side();
  }

  function stop() {
    mem.stopped = true;
    mem.running = false;
    if (mem.loopTimer) clearTimeout(mem.loopTimer);
    if (mem.sideTimer) clearTimeout(mem.sideTimer);
    persistState();
  }

  function health() {
    const on = recorderEnabled();
    const disk = diskInfo();
    return {
      enabled: on,
      status: on && mem.running ? "on" : "off",
      running: on && mem.running,
      lastSave: mem.lastSave,
      aircraftSeenToday: mem.seenToday.size,
      writable: mem.writable,
      error: mem.error,
      errorSince: mem.errorSince,
      pointsLost: mem.lostPoints,
      pendingPoints: mem.pending.filter((p) => p.kind === "point").length,
      futureSkipped: mem.futureSkipped,
      badArchives: mem.badArchives.slice(),
      compressWaiting: mem.compressRetry.size,
      diskUsedBytes: disk.diskUsedBytes,
      diskUsedPercent: disk.diskUsedPercent,
      diskWarning: disk.diskWarning,
      oldestDay: pointFileSummary().oldestDay,
      retainDays: settings.retainDays,
      dayFileCount: pointFileSummary().dayFileCount,
      perimeters: {
        count: mem.perimeters.size,
        ageSec: mem.perimeterAt ? Math.round((nowMs() - mem.perimeterAt) / 1000) : null,
        lastError: mem.perimeterError,
      },
    };
  }

  function quarantineBad(file) {
    const bad = file + ".bad";
    try {
      if (existsSync(file)) renameSync(file, bad);
      if (!mem.badArchives.includes(bad)) mem.badArchives.push(bad);
    } catch (e) {
      noteSoftError(e);
    }
  }

  function listPointFiles(hex) {
    const dir = join(pointsDir, hex);
    try {
      if (!existsSync(dir)) return [];
      return readdirSync(dir)
        .filter((n) => n.endsWith(".pts") || n.endsWith(".pts.gz"))
        .map((n) => join(dir, n))
        .sort();
    } catch (e) {
      noteSoftError(e);
      return [];
    }
  }

  function readHistory(hex, from, to) {
    const fromMs = from == null || from === "" ? 0 : Number.isFinite(Number(from)) ? Number(from) : Date.parse(from);
    const toMs = to == null || to === "" ? Infinity : Number.isFinite(Number(to)) ? Number(to) : Date.parse(to);
    const out = [];
    const opened = [];
    const fromDay = Number.isFinite(fromMs) && fromMs > 0 ? addPacificDays(pacificDay(fromMs), -1) : null;
    const toDay = Number.isFinite(toMs) && toMs < Infinity ? addPacificDays(pacificDay(toMs), 1) : null;
    for (const file of listPointFiles(hex)) {
      const day = file.slice(file.lastIndexOf("/") + 1, file.lastIndexOf("/") + 11);
      if (fromDay && day < fromDay) continue;
      if (toDay && day > toDay) continue;
      opened.push(file);
      const result = readPointFileResult(file, hex);
      if (!result.ok) {
        if (file.endsWith(".gz")) quarantineBad(file);
        continue;
      }
      for (const point of result.points) {
        if (point.t >= fromMs && point.t <= toMs) out.push(point);
      }
    }
    mem.lastHistoryFiles = opened;
    return mergePoints([out]).filter((point) => point.t >= fromMs && point.t <= toMs);
  }

  function lastPointBefore(hex, beforeMs) {
    const files = listPointFiles(hex);
    const beforeDay = addPacificDays(pacificDay(beforeMs), -1);
    let newest = null;
    for (const file of files) {
      const day = file.slice(file.lastIndexOf("/") + 1, file.lastIndexOf("/") + 11);
      if (day < beforeDay) newest = file;
    }
    if (!newest) return null;
    const result = readPointFileResult(newest, hex);
    if (!result.ok) return null;
    let last = null;
    for (const point of result.points) {
      if (point.t < beforeMs && (!last || point.t >= last.t)) last = point;
    }
    return last;
  }

  function firstRecorded(hex) {
    for (const file of listPointFiles(hex)) {
      const result = readPointFileResult(file, hex);
      if (!result.ok || !result.points.length) continue;
      return result.points[0].t;
    }
    return null;
  }

  function eventsFor(kind, atMs) {
    const file = kind === "fires" ? firesFile : kind === "tfrs" ? tfrsFile : perimetersFile;
    const endDay = pacificDay(atMs);
    const startDay = addPacificDays(endDay, -settings.retainDays);
    let incomplete = false;
    const good = closestGoodSnapshot(kind, endDay);
    if (!good) {
      const damaged = snapshotDays(kind).some((day) => day < endDay && !existsSync(snapshotPath(kind, day)));
      if (damaged) rebuildSnapshots(kind, startDay);
    } else {
      const newerMissing = archiveDays(kind).some((day) => day > good.day && day < endDay && !existsSync(snapshotPath(kind, day)));
      if (newerMissing) rebuildSnapshots(kind, addPacificDays(good.day, 1));
    }
    const snap = closestGoodSnapshot(kind, endDay);
    const rows = [];
    if (snap) rows.push(...snap.rows);
    const fromDay = snap ? addPacificDays(snap.day, 1) : startDay;
    const dir = archiveDir(kind);
    if (existsSync(dir)) {
      for (const name of readdirSync(dir).sort()) {
        if (!name.endsWith(".jsonl.gz")) continue;
        const day = name.slice(0, 10);
        if (day < fromDay || day > endDay) continue;
        const read = readArchiveDay(kind, day);
        if (!read.ok) incomplete = true;
        else rows.push(...read.events);
      }
    }
    if (existsSync(dir)) {
      for (const name of readdirSync(dir)) {
        if (name.endsWith(".jsonl.gz.bad")) {
          const day = name.slice(0, 10);
          if (day >= fromDay && day <= endDay) incomplete = true;
        }
      }
    }
    rows.push(...readEvents(file));
    rows.sort((a, b) => a.t - b.t);
    const seen = new Set();
    const unique = [];
    for (const ev of rows) {
      const key = eventKey(ev);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(ev);
    }
    mem.lastActiveFiles = { kind, snapDay: snap ? snap.day : null, fromDay, endDay, incomplete };
    return { rows: unique, incomplete };
  }

  /** Events needed to replay a span, with the time each was recorded. */
  function eventsThrough(kind, atMs) {
    return eventsFor(kind, atMs);
  }
  function hasEvents() {
    return [firesFile, tfrsFile].some((f) => existsSync(f)) || existsSync(join(dataDir, "archives"));
  }

  function activeAt(kind, at) {
    const atMs = at == null || at === "" ? nowMs() : Number.isFinite(Number(at)) ? Number(at) : Date.parse(at);
    const found = eventsFor(kind, atMs);
    return { active: replayActive(found.rows, atMs), incomplete: found.incomplete };
  }

  return {
    start,
    stop,
    setRosterHexes(list) {
      if (!rosterHexes) return;
      rosterHexes.clear();
      for (const hex of list || []) {
        const clean = String(hex || "").toLowerCase();
        if (/^[0-9a-f]{6}$/.test(clean)) rosterHexes.add(clean);
      }
    },
    health,
    readHistory,
    lastPointBefore,
    slowRuns() {
      return mem.slowRuns;
    },
    lastPoints() {
      const out = new Map();
      for (const [hex, point] of mem.lastByHex) out.set(hex, point);
      for (const [hex, point] of mem.lastObserved) {
        const prev = out.get(hex);
        if (!prev || point.t >= prev.t) out.set(hex, point);
      }
      return out;
    },
    firstRecorded,
    activeAt,
    eventsThrough,
    hasEvents,
    archiveOpens() {
      return mem.archiveOpens || 0;
    },
    historyFiles() {
      return (mem.lastHistoryFiles || []).slice();
    },
    oldestDay() {
      return pointFileSummary().oldestDay;
    },
    displayLimits() {
      return {
        historyMaxDays: setting("historyMaxDays", 4),
        baseNearNm: setting("baseNearNm", 3),
        airportNearNm: setting("airportNearNm", 3),
        airborneNowMs: setting("airborneNowMs", 600000),
        legGapMs: setting("legGapMs", 2700000),
        parkNearNm: setting("parkNearNm", 1.6),
        parkMaxKt: setting("parkMaxKt", 40),
        parkMinMs: setting("parkMinMs", 120000),
        takeoffNearNm: setting("takeoffNearNm", 10),
        takeoffMaxKt: setting("takeoffMaxKt", 450),
      };
    },
    recordAircraft,
    refreshFires,
    refreshTfrs,
    refreshPerimeters,
    cleanup,
    compressNextFinishedDay,
    openStorage,
    settings,
    mem,
  };
}
