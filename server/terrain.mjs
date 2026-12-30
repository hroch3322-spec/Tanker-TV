import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PNG } from "pngjs";

const DEFAULT_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12";
const M_TO_FT = 3.280839895;
const ZOOM = 12;
const TILE = 256;
const WORLD = TILE * 2 ** ZOOM;
const TILE_MS = Math.max(1000, Number(process.env.ATV_TILE_MS) || 5000);
const REQUEST_MS = 10000;
const MAX_TILES_AT_ONCE = 6;
const MAX_DECODED = 64;
export const TERRAIN_LIMIT_BYTES = 500 * 1024 * 1024;

let active = 0;
const waiters = [];
const inflight = new Map();
const decoded = new Map();

function terrainBase() {
  return ((process.env.ATV_TERRAIN_URL || "").trim() || DEFAULT_URL).replace(/\/$/, "");
}

async function withSlot(fn) {
  if (active >= MAX_TILES_AT_ONCE) await new Promise((resolve) => waiters.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    const next = waiters.shift();
    if (next) next();
  }
}

export function worldPixel(lat, lon) {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const x = ((lon + 180) / 360) * WORLD;
  const s = Math.sin((clamped * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD;
  return { x, y };
}

export function terrariumMeters(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

function tileKey(x, y) {
  return x + "/" + y;
}

function tileFile(dataDir, x, y) {
  return join(dataDir, "terrain", "12", String(x), y + ".png");
}

function decodeTile(buf) {
  const png = PNG.sync.read(buf);
  if (!png || png.width !== TILE || png.height !== TILE || !png.data || png.data.length < TILE * TILE * 4) {
    throw new Error("tile");
  }
  return png;
}

function remember(key, png) {
  if (decoded.has(key)) decoded.delete(key);
  decoded.set(key, png);
  while (decoded.size > MAX_DECODED) {
    const oldest = decoded.keys().next().value;
    decoded.delete(oldest);
  }
}

function recall(key) {
  const png = decoded.get(key);
  if (!png) return null;
  decoded.delete(key);
  decoded.set(key, png);
  return png;
}

export function decodedTileCount() {
  return decoded.size;
}

function touch(file) {
  try {
    const now = new Date();
    utimesSync(file, now, now);
  } catch {
    // A read-only disk still shows the height.
  }
}

function readDisk(dataDir, x, y) {
  const file = tileFile(dataDir, x, y);
  if (!existsSync(file)) return null;
  try {
    const png = decodeTile(readFileSync(file));
    touch(file);
    return png;
  } catch {
    try {
      rmSync(file, { force: true });
    } catch {
      // Leave a damaged file if it cannot be removed.
    }
    return null;
  }
}

function saveTile(dataDir, x, y, buf) {
  const file = tileFile(dataDir, x, y);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + "." + process.pid + "." + Date.now() + ".tmp";
  writeFileSync(tmp, buf);
  renameSync(tmp, file);
}

function listTiles(root) {
  const files = [];
  if (!existsSync(root)) return files;
  for (const x of readdirSync(root)) {
    const dir = join(root, x);
    let names = [];
    try {
      if (!statSync(dir).isDirectory()) continue;
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".png")) continue;
      const file = join(dir, name);
      try {
        const st = statSync(file);
        files.push({ file, size: st.size, mtime: st.mtimeMs });
      } catch {
        // Skip a file that disappeared.
      }
    }
  }
  return files;
}

export function trimTerrain(dataDir, limit = TERRAIN_LIMIT_BYTES) {
  const root = join(dataDir, "terrain", "12");
  const files = listTiles(root);
  let total = files.reduce((sum, file) => sum + file.size, 0);
  files.sort((a, b) => a.mtime - b.mtime || a.file.localeCompare(b.file));
  for (const file of files) {
    if (total <= limit) break;
    try {
      rmSync(file.file, { force: true });
      total -= file.size;
    } catch {
      // A locked file stays until the next trim.
    }
  }
}

export function prepareTerrain(dataDir) {
  try {
    rmSync(join(dataDir, "elevations"), { recursive: true, force: true });
  } catch {
    // Old elevation files can stay if the disk refuses the delete.
  }
  try {
    trimTerrain(dataDir);
  } catch {
    // A trim failure still lets the server start.
  }
}

async function downloadTile(x, y, timeoutMs) {
  if (timeoutMs <= 0) throw new Error("tile");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${terrainBase()}/${x}/${y}.png`, { signal: ctrl.signal });
    if (!res.ok) throw new Error("tile");
    const buf = Buffer.from(await res.arrayBuffer());
    const png = decodeTile(buf);
    return { buf, png };
  } finally {
    clearTimeout(timer);
  }
}

function loadTile(dataDir, x, y, deadline) {
  const key = dataDir + ":" + tileKey(x, y);
  const cached = recall(key);
  if (cached) return Promise.resolve(cached);
  const disk = readDisk(dataDir, x, y);
  if (disk) {
    remember(key, disk);
    return Promise.resolve(disk);
  }
  if (inflight.has(key)) return inflight.get(key);
  const work = withSlot(async () => {
    const again = recall(key) || readDisk(dataDir, x, y);
    if (again) {
      remember(key, again);
      return again;
    }
    const left = Math.min(TILE_MS, deadline - Date.now());
    const got = await downloadTile(x, y, left);
    try {
      saveTile(dataDir, x, y, got.buf);
    } catch {
      // A full disk still shows the height.
    }
    remember(key, got.png);
    return got.png;
  }).finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, work);
  return work;
}

function pixelMeters(tiles, gx, gy) {
  if (gy < 0 || gy >= WORLD) return null;
  const wrapped = ((gx % WORLD) + WORLD) % WORLD;
  const x = Math.floor(wrapped / TILE);
  const y = Math.floor(gy / TILE);
  const png = tiles.get(tileKey(x, y));
  if (!png) return null;
  const px = wrapped - x * TILE;
  const py = gy - y * TILE;
  const i = (py * TILE + px) * 4;
  return terrariumMeters(png.data[i], png.data[i + 1], png.data[i + 2]);
}

function sampleFeet(tiles, lat, lon) {
  const pixel = worldPixel(lat, lon);
  const gx = pixel.x - 0.5;
  const gy = pixel.y - 0.5;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const h00 = pixelMeters(tiles, x0, y0);
  const h10 = pixelMeters(tiles, x0 + 1, y0);
  const h01 = pixelMeters(tiles, x0, y0 + 1);
  const h11 = pixelMeters(tiles, x0 + 1, y0 + 1);
  if (h00 == null || h10 == null || h01 == null || h11 == null) return null;
  const meters = h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
  if (!Number.isFinite(meters)) return null;
  return meters * M_TO_FT;
}

function tilesForPoint(lat, lon) {
  const pixel = worldPixel(lat, lon);
  const gx = pixel.x - 0.5;
  const gy = pixel.y - 0.5;
  const corners = [
    [Math.floor(gx), Math.floor(gy)],
    [Math.floor(gx) + 1, Math.floor(gy)],
    [Math.floor(gx), Math.floor(gy) + 1],
    [Math.floor(gx) + 1, Math.floor(gy) + 1],
  ];
  const keys = [];
  for (const [x, y] of corners) {
    if (y < 0 || y >= WORLD) continue;
    const wrapped = ((x % WORLD) + WORLD) % WORLD;
    keys.push(tileKey(Math.floor(wrapped / TILE), Math.floor(y / TILE)));
  }
  return keys;
}

export async function groundElevations(dataDir, points) {
  const deadline = Date.now() + REQUEST_MS;
  const needed = new Set();
  for (const point of points) {
    if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
    for (const key of tilesForPoint(point.lat, point.lon)) needed.add(key);
  }
  const tiles = new Map();
  const jobs = [...needed].map(async (key) => {
    const [x, y] = key.split("/").map(Number);
    try {
      const png = await loadTile(dataDir, x, y, deadline);
      if (png) tiles.set(key, png);
    } catch {
      // A missing tile leaves only those heights blank.
    }
  });
  let timer;
  await Promise.race([
    Promise.all(jobs),
    new Promise((resolve) => {
      timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
    }),
  ]);
  clearTimeout(timer);
  try {
    trimTerrain(dataDir);
  } catch {
    // Heights already in hand still go back to the page.
  }
  const feet = points.map((point) => {
    if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return null;
    return sampleFeet(tiles, point.lat, point.lon);
  });
  return { failed: feet.some((value) => value == null), feet };
}

/**
 * Heights from tiles already saved on disk. Never downloads. Each answer is
 * remembered. `budgetMs` caps decoding in one burst; places past the cap are
 * read in the background and answer null until then.
 */
export function savedElevations(dataDir, budgetMs = Infinity) {
  const known = new Map();
  const later = new Map();
  let spent = 0;
  let windowOpen = false;

  function read(key, lat, lon) {
    try {
      const pixel = worldPixel(lat, lon);
      const x = Math.floor(pixel.x / TILE);
      const y = Math.floor(pixel.y / TILE);
      const cacheKey = dataDir + ":" + tileKey(x, y);
      let png = recall(cacheKey);
      if (!png) {
        const file = tileFile(dataDir, x, y);
        if (!existsSync(file)) return null;
        png = decodeTile(readFileSync(file));
        remember(cacheKey, png);
      }
      const px = Math.min(TILE - 1, Math.floor(pixel.x - x * TILE));
      const py = Math.min(TILE - 1, Math.floor(pixel.y - y * TILE));
      const i = (py * TILE + px) * 4;
      const feet = terrariumMeters(png.data[i], png.data[i + 1], png.data[i + 2]) * M_TO_FT;
      if (!Number.isFinite(feet)) return null;
      known.set(key, feet);
      return feet;
    } catch {
      return null;
    }
  }

  function drain() {
    const next = later.entries().next().value;
    if (!next) return;
    const [key, [lat, lon]] = next;
    later.delete(key);
    if (!known.has(key)) read(key, lat, lon);
    if (later.size) setImmediate(drain);
  }

  return function elevationAt(lat, lon) {
    const key = lat + "," + lon;
    if (known.has(key)) return known.get(key);
    if (later.has(key)) return null;
    if (spent >= budgetMs) {
      if (!later.size) setImmediate(drain);
      later.set(key, [lat, lon]);
      return null;
    }
    const t0 = performance.now();
    const feet = read(key, lat, lon);
    spent += performance.now() - t0;
    if (!windowOpen) {
      windowOpen = true;
      setImmediate(() => {
        spent = 0;
        windowOpen = false;
      });
    }
    return feet;
  };
}
