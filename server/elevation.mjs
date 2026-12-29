import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples";
const M_TO_FT = 3.280839895;

let active = 0;
const waiters = [];
const inflight = new Map();

function elevationUrl() {
  return (process.env.ATV_ELEVATION_URL || "").trim() || DEFAULT_URL;
}

async function withSlot(fn) {
  if (active >= 2) await new Promise((resolve) => waiters.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    const next = waiters.shift();
    if (next) next();
  }
}

function cachePath(dataDir, hex, key) {
  return join(dataDir, "elevations", hex, key + ".json");
}

function readCache(file) {
  if (!existsSync(file)) return null;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (!saved || typeof saved !== "object" || !saved.points || typeof saved.points !== "object") return null;
    return saved;
  } catch {
    return null;
  }
}

function writeCache(file, body) {
  mkdirSync(join(file, ".."), { recursive: true });
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(body));
  renameSync(tmp, file);
}

async function fetchBatch(points, timeoutMs) {
  if (timeoutMs <= 0) throw new Error("elevation");
  const geometry = {
    points: points.map((point) => [point.lon, point.lat]),
    spatialReference: { wkid: 4326 },
  };
  const body = new URLSearchParams({
    geometry: JSON.stringify(geometry),
    geometryType: "esriGeometryMultipoint",
    returnFirstValueOnly: "true",
    interpolation: "RSP_BilinearInterpolation",
    f: "json",
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(elevationUrl(), { method: "POST", body, signal: ctrl.signal });
    if (!res.ok) throw new Error("elevation");
    const json = await res.json();
    if (!json || !Array.isArray(json.samples)) throw new Error("elevation");
    const byId = new Map();
    for (const sample of json.samples) {
      const id = Number(sample.locationId);
      const raw = sample.value;
      if (!Number.isFinite(id)) continue;
      if (raw == null || raw === "NoData" || !Number.isFinite(Number(raw))) byId.set(id, null);
      else byId.set(id, Number(raw) * M_TO_FT);
    }
    return points.map((_, index) => (byId.has(index) ? byId.get(index) : null));
  } finally {
    clearTimeout(timer);
  }
}

export async function groundElevations(dataDir, hex, key, points, finished) {
  const flightKey = hex + ":" + key;
  if (inflight.has(flightKey)) return inflight.get(flightKey);
  const work = (async () => {
    const file = cachePath(dataDir, hex, key);
    const saved = readCache(file) || { points: {} };
    const missing = [];
    for (const point of points) {
      const id = String(point.t);
      if (saved.points[id] == null) missing.push(point);
    }
    let failed = false;
    const deadline = Date.now() + 10000;
    for (let i = 0; i < missing.length; i += 500) {
      const left = deadline - Date.now();
      if (left <= 0) {
        failed = true;
        break;
      }
      const batch = missing.slice(i, i + 500);
      try {
        const values = await withSlot(() => fetchBatch(batch, Math.max(1, deadline - Date.now())));
        values.forEach((value, index) => {
          if (value == null) return;
          saved.points[String(batch[index].t)] = value;
        });
        if (values.some((value) => value == null)) failed = true;
      } catch {
        failed = true;
        break;
      }
    }
    if (Object.keys(saved.points).length) {
      try {
        writeCache(file, saved);
      } catch {
        // A full disk still shows the track.
      }
    }
    void finished;
    return {
      failed,
      feet: points.map((point) => {
        const value = saved.points[String(point.t)];
        return value == null ? null : value;
      }),
    };
  })();
  inflight.set(flightKey, work);
  try {
    return await work;
  } finally {
    inflight.delete(flightKey);
  }
}

export function dropOldElevations(dataDir, cutoffDay) {
  const root = join(dataDir, "elevations");
  if (!existsSync(root)) return;
  for (const hex of readdirSync(root)) {
    const dir = join(root, hex);
    if (!statSync(dir).isDirectory()) continue;
    for (const name of readdirSync(dir)) {
      const file = join(dir, name);
      const ageDay = statSync(file).mtime.toISOString().slice(0, 10);
      if (ageDay < cutoffDay) rmSync(file);
    }
  }
}
