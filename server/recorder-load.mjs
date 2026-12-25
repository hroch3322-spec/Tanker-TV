import "./test-fetch.mjs";
/**
 * Fake-feed load checks for the recorder. Does not call airplanes.live.
 */
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import fleet from "../src/data/fleet.json" with { type: "json" };
import { createRecorder, decodePoint, encodePoint, pacificDay } from "./recorder.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HEXES = fleet.map((row) => String(row.h || "").toLowerCase()).filter((h) => /^[0-9a-f]{6}$/.test(h)).slice(0, 133);

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

function closeServer(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
}

function freePort() {
  const server = createServer();
  return listen(server).then(async (port) => {
    await closeServer(server);
    return port;
  });
}

async function waitHealth(port) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server did not start");
}

function dirBytes(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    total += name.isDirectory() ? dirBytes(path) : readFileSync(path).length;
  }
  return total;
}

function movingAircraft(now) {
  const step = Math.floor(now / 5000);
  return HEXES.map((hex, i) => ({
    hex,
    lat: 39 + (i % 20) * 0.01 + step * 0.0001,
    lon: -105 - (i % 15) * 0.01,
    alt_baro: 12000,
    alt_geom: 12100,
    gs: 220,
    track: 90,
    baro_rate: 0,
    seen_pos: 0,
  }));
}

async function pollGapTest(hangSide) {
  const hits = [];
  const feed = createServer((req, res) => {
    if (String(req.url || "").startsWith("/v2/hex/")) {
      hits.push(Date.now());
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ now: Date.now(), ac: movingAircraft(Date.now()) }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const side = createServer((req, res) => {
    if (hangSide) return;
    const url = String(req.url || "");
    if (url.includes("WFIGS_Incident") || url.startsWith("/perim") || url.startsWith("/tfr")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(url.startsWith("/tfr-list") ? "[]" : '{"features":[]}');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const feedPort = await listen(feed);
  const sidePort = await listen(side);
  const settings = join(mkdtempSync(join(tmpdir(), "atv-load-set-")), "local-settings.json");
  writeFileSync(settings, JSON.stringify({ airplanesLiveKey: "fake-load-key", aircraftPollSeconds: 5 }));
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.mjs"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
      ATV_RECORDER: "1",
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      ATV_DATA_DIR: mkdtempSync(join(tmpdir(), "atv-load-data-")),
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
      ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
      ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
      ATV_FIRE_BASE: `http://127.0.0.1:${sidePort}/`,
      ATV_PERIMETER_URL: `http://127.0.0.1:${sidePort}/perim`,
      ATV_TFR_WFS: `http://127.0.0.1:${sidePort}/tfr-wfs`,
      ATV_TFR_LIST: `http://127.0.0.1:${sidePort}/tfr-list`,
      ATV_TFR_DOWNLOAD: `http://127.0.0.1:${sidePort}/tfr-download/`,
    },
    stdio: "ignore",
  });
  await waitHealth(port);
  const start = Date.now();
  await new Promise((r) => setTimeout(r, 5 * 60 * 1000));
  const windowHits = hits.filter((t) => t >= start);
  const gaps = windowHits.slice(1).map((t, i) => t - windowHits[i]);
  const maxGap = gaps.length ? Math.max(...gaps) : null;
  child.kill("SIGTERM");
  await closeServer(feed);
  await closeServer(side);
  return { polls: windowHits.length, maxGapMs: maxGap, hangSide, gapsOver6: gaps.filter((g) => g > 6000) };
}

function writeBusyWeek(dir) {
  const now = Date.now();
  for (let d = 6; d >= 0; d--) {
    const dayStart = Date.UTC(
      new Date(now).getUTCFullYear(),
      new Date(now).getUTCMonth(),
      new Date(now).getUTCDate() - d,
    );
    const day = pacificDay(dayStart + 12 * 3600 * 1000);
    for (const hex of HEXES) {
      const folder = join(dir, "points", hex);
      mkdirSync(folder, { recursive: true });
      const lines = [];
      for (let t = dayStart; t < dayStart + 10 * 3600 * 1000; t += 5000) {
        lines.push(
          encodePoint({
            t,
            lat: 39.5,
            lon: -105,
            alt_baro: 12000,
            alt_geom: 12100,
            gs: 220,
            track: 90,
            vr: 0,
            source: "fake",
          }),
        );
      }
      for (let t = dayStart + 10 * 3600 * 1000; t < dayStart + 24 * 3600 * 1000; t += 300000) {
        lines.push(
          encodePoint({
            t,
            lat: 38.8,
            lon: -104.7,
            alt_baro: "ground",
            alt_geom: 6000,
            gs: 0,
            track: 0,
            vr: 0,
            source: "fake",
          }),
        );
      }
      const file = join(folder, day + ".pts");
      writeFileSync(file, lines.join("\n") + "\n");
      if (d > 0) {
        writeFileSync(file + ".gz", gzipSync(readFileSync(file)));
        unlinkSync(file);
      }
    }
  }
}

async function weekPageTest() {
  const dataDir = mkdtempSync(join(tmpdir(), "atv-week-"));
  writeBusyWeek(dataDir);
  const feed = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"now":1,"ac":[]}');
  });
  const feedPort = await listen(feed);
  const settings = join(mkdtempSync(join(tmpdir(), "atv-week-set-")), "local-settings.json");
  writeFileSync(settings, JSON.stringify({ airplanesLiveKey: "fake-load-key", aircraftPollSeconds: 5 }));
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.mjs"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
      ATV_RECORDER: "1",
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      ATV_DATA_DIR: dataDir,
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
      ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
      ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
      ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
      ATV_PERIMETER_URL: `http://127.0.0.1:${feedPort}/perim`,
      ATV_TFR_WFS: `http://127.0.0.1:${feedPort}/tfr-wfs`,
      ATV_TFR_LIST: `http://127.0.0.1:${feedPort}/tfr-list`,
    },
    stdio: "ignore",
  });
  await waitHealth(port);
  const paths = ["/", "/api/health", "/api/aircraft"];
  const times = {};
  for (const path of paths) {
    const t0 = Date.now();
    const r = await fetch(`http://127.0.0.1:${port}${path}`);
    await r.arrayBuffer();
    times[path] = Date.now() - t0;
  }
  child.kill("SIGTERM");
  await closeServer(feed);
  return { pageMs: times, maxPageMs: Math.max(...Object.values(times)), diskBytes: dirBytes(dataDir) };
}

function firePerimeterDisk() {
  const dir = mkdtempSync(join(tmpdir(), "atv-fires-"));
  const start = Date.now() - 8 * 24 * 3600 * 1000;
  const fireLines = [];
  const periLines = [];
  for (let i = 0; i < 200; i++) {
    const id = "fire" + i;
    fireLines.push(JSON.stringify({ t: start, op: "upsert", id, data: { n: "Fire " + i, irwin: id, la: 39, lo: -105 } }));
    periLines.push(
      JSON.stringify({
        t: start,
        op: "upsert",
        id,
        data: {
          name: "Fire " + i,
          irwin: id,
          acres: 100,
          method: "IR",
          mappedAt: start,
          geometry: { type: "Polygon", coordinates: [[[-105, 39], [-104.9, 39], [-104.9, 39.1], [-105, 39.1], [-105, 39]]] },
        },
      }),
    );
  }
  for (let t = start; t <= Date.now(); t += 15 * 60 * 1000) {
    const id = "fire0";
    periLines.push(
      JSON.stringify({
        t,
        op: "upsert",
        id,
        data: {
          name: "Fire 0",
          irwin: id,
          acres: 100 + (t - start) / 1000,
          method: "IR",
          mappedAt: t,
          geometry: { type: "Polygon", coordinates: [[[-105, 39], [-104.9, 39], [-104.9, 39.1], [-105, 39.1], [-105, 39]]] },
        },
      }),
    );
  }
  writeFileSync(join(dir, "fires.jsonl"), fireLines.join("\n") + "\n");
  writeFileSync(join(dir, "perimeters.jsonl"), periLines.join("\n") + "\n");
  return { diskBytes: dirBytes(dir), perimeterRecords: periLines.length };
}

async function writeFailureRecovery() {
  const dataDir = mkdtempSync(join(tmpdir(), "atv-fail-"));
  const recorder = createRecorder({
    dataDir,
    nowMs: Date.now,
    rosterHexes: [HEXES[0]],
    getAircraft: async () => ({ ok: true, stale: false, ac: [], now: Date.now() }),
  });
  recorder.openStorage();
  const hex = HEXES[0];
  recorder.recordAircraft({
    ok: true,
    stale: false,
    now: Date.now(),
    ac: [{ hex, lat: 39.1, lon: -105, alt_baro: 10000, seen_pos: 0 }],
  });
  const day = pacificDay(Date.now());
  const pointFile = join(dataDir, "points", hex, day + ".pts");
  chmodSync(pointFile, 0o444);
  const t2 = Date.now() + 5000;
  recorder.recordAircraft({
    ok: true,
    stale: false,
    now: t2,
    ac: [{ hex, lat: 39.2, lon: -105, alt_baro: 10000, seen_pos: 0 }],
  });
  const healthDuring = recorder.health();
  chmodSync(pointFile, 0o644);
  recorder.recordAircraft({
    ok: true,
    stale: false,
    now: t2 + 5000,
    ac: [{ hex, lat: 39.3, lon: -105, alt_baro: 10000, seen_pos: 0 }],
  });
  const points = recorder.readHistory(hex);
  return {
    errorDuring: healthDuring.error,
    pendingDuring: healthDuring.pendingPoints,
    saved: points.map((p) => p.lat),
    lost: recorder.health().pointsLost,
  };
}

function restartMidWrite() {
  const dataDir = mkdtempSync(join(tmpdir(), "atv-tear-"));
  const hex = HEXES[0];
  const day = pacificDay(Date.now());
  mkdirSync(join(dataDir, "points", hex), { recursive: true });
  const file = join(dataDir, "points", hex, day + ".pts");
  writeFileSync(file, encodePoint({ t: Date.now() - 10000, lat: 39, lon: -105, alt_baro: 9000 }) + "\nHALF");
  const recorder = createRecorder({ dataDir, rosterHexes: [hex] });
  recorder.openStorage();
  recorder.recordAircraft({
    ok: true,
    stale: false,
    now: Date.now(),
    ac: [{ hex, lat: 39.4, lon: -105, alt_baro: 9100, seen_pos: 0 }],
  });
  const text = readFileSync(file, "utf8");
  const points = text
    .split("\n")
    .map((line) => decodePoint(line, hex))
    .filter(Boolean);
  return { tornGone: !text.includes("HALF"), points: points.map((p) => p.lat), endsWithNewline: text.endsWith("\n") };
}

async function pacificMidnightTest() {
  const dataDir = mkdtempSync(join(tmpdir(), "atv-midnight-"));
  // 2026-12-25 07:59:40 UTC is 11:59:40 PM Pacific on Dec 24.
  let clock = Date.parse("2026-12-25T07:59:40.000Z");
  const clockFile = join(mkdtempSync(join(tmpdir(), "atv-midnight-clock-")), "clock.txt");
  writeFileSync(clockFile, String(clock));
  const feed = createServer((req, res) => {
    if (!String(req.url || "").startsWith("/v2/hex/")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"features":[]}');
      return;
    }
    const step = Math.floor(clock / 5000);
    const ac = HEXES.map((hex, i) => ({
      hex,
      lat: 39 + (i % 20) * 0.01 + step * 0.0001,
      lon: -105,
      alt_baro: 12000,
      seen_pos: 0,
    }));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ now: clock, ac }));
  });
  const feedPort = await listen(feed);
  const settings = join(mkdtempSync(join(tmpdir(), "atv-midnight-set-")), "local-settings.json");
  writeFileSync(settings, JSON.stringify({ airplanesLiveKey: "fake-load-key", aircraftPollSeconds: 5 }));
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.mjs"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
      ATV_RECORDER: "1",
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      ATV_CLOCK_FILE: clockFile,
      ATV_DATA_DIR: dataDir,
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
      ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
      ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
      ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
      ATV_PERIMETER_URL: `http://127.0.0.1:${feedPort}/perim`,
      ATV_TFR_WFS: `http://127.0.0.1:${feedPort}/tfr-wfs`,
      ATV_TFR_LIST: `http://127.0.0.1:${feedPort}/tfr-list`,
    },
    stdio: "ignore",
  });
  await waitHealth(port);
  const advance = async (ms) => {
    clock = ms;
    writeFileSync(clockFile, String(clock));
    await new Promise((r) => setTimeout(r, 6500));
  };
  await new Promise((r) => setTimeout(r, 1500));
  await advance(Date.parse("2026-12-25T07:59:58.000Z"));
  await advance(Date.parse("2026-12-25T08:00:02.000Z"));
  await advance(Date.parse("2026-12-25T08:00:12.000Z"));
  // Give compression time to finish one file at a time.
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const left = HEXES.filter((hex) => existsSync(join(dataDir, "points", hex, "2026-12-24.pts")));
    if (!left.length) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill("SIGTERM");
  await closeServer(feed);
  let lost = 0;
  let doubled = 0;
  let outOfOrder = 0;
  let lateFound = 0;
  const lateT = Date.parse("2026-12-25T07:59:58.000Z");
  for (const hex of HEXES) {
    const folder = join(dataDir, "points", hex);
    const points = [];
    if (existsSync(folder)) {
      for (const name of readdirSync(folder)) {
        if (!name.endsWith(".pts") && !name.endsWith(".pts.gz")) continue;
        const file = join(folder, name);
        let text = readFileSync(file);
        if (name.endsWith(".gz")) {
          const { gunzipSync } = await import("node:zlib");
          text = gunzipSync(text);
        }
        for (const line of text.toString("utf8").split("\n")) {
          const point = decodePoint(line, hex);
          if (point) points.push(point);
        }
      }
    }
    const keys = new Set();
    for (let i = 0; i < points.length; i++) {
      const key = points[i].t + "," + points[i].lat + "," + points[i].lon;
      if (keys.has(key)) doubled += 1;
      keys.add(key);
      if (i && points[i].t < points[i - 1].t) outOfOrder += 1;
      if (pacificDay(points[i].t) === "2026-12-24") lateFound += 1;
    }
    if (!points.length) lost += 1;
    if (!existsSync(join(folder, "2026-12-24.pts.gz")) && !existsSync(join(folder, "2026-12-24.pts"))) lost += 1;
  }
  return {
    ok: lost === 0 && doubled === 0 && outOfOrder === 0 && lateFound >= HEXES.length,
    lost,
    doubled,
    outOfOrder,
    lateFound,
    aircraft: HEXES.length,
  };
}

async function compressFreezeTest() {
  const dataDir = mkdtempSync(join(tmpdir(), "atv-freeze-"));
  const day = "2026-12-24";
  for (const hex of HEXES) {
    const folder = join(dataDir, "points", hex);
    mkdirSync(folder, { recursive: true });
    const lines = [];
    const start = Date.parse("2026-12-24T18:00:00.000Z");
    for (let t = start; t < start + 10 * 3600 * 1000; t += 5000) {
      lines.push(encodePoint({ t, lat: 39.5, lon: -105, alt_baro: 12000, gs: 200 }));
    }
    writeFileSync(join(folder, day + ".pts"), lines.join("\n") + "\n");
  }
  const clockFile = join(mkdtempSync(join(tmpdir(), "atv-freeze-clock-")), "clock.txt");
  writeFileSync(clockFile, String(Date.parse("2026-12-25T08:05:00.000Z")));
  const feed = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"now":1,"ac":[],"features":[]}');
  });
  const feedPort = await listen(feed);
  const settings = join(mkdtempSync(join(tmpdir(), "atv-freeze-set-")), "local-settings.json");
  writeFileSync(settings, JSON.stringify({ airplanesLiveKey: "fake-load-key", aircraftPollSeconds: 5 }));
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.mjs"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
      ATV_RECORDER: "1",
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      ATV_CLOCK_FILE: clockFile,
      ATV_DATA_DIR: dataDir,
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
      ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
      ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
      ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
      ATV_PERIMETER_URL: `http://127.0.0.1:${feedPort}/perim`,
      ATV_TFR_WFS: `http://127.0.0.1:${feedPort}/tfr`,
      ATV_TFR_LIST: `http://127.0.0.1:${feedPort}/tfr-list`,
    },
    stdio: "ignore",
  });
  await waitHealth(port);
  let maxHealthMs = 0;
  const until = Date.now() + 150000;
  while (Date.now() < until) {
    const t0 = Date.now();
    await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.arrayBuffer());
    maxHealthMs = Math.max(maxHealthMs, Date.now() - t0);
    const left = HEXES.filter((hex) => existsSync(join(dataDir, "points", hex, day + ".pts")));
    if (!left.length) break;
    await new Promise((r) => setTimeout(r, 40));
  }
  child.kill("SIGTERM");
  await closeServer(feed);
  const compressed = HEXES.filter((hex) => existsSync(join(dataDir, "points", hex, day + ".pts.gz"))).length;
  return { maxHealthMs, compressed };
}

const report = {};
report.moving = await pollGapTest(false);
report.hanging = await pollGapTest(true);
report.weekPages = await weekPageTest();
report.busyWeekDiskBytes = report.weekPages.diskBytes;
report.fires = firePerimeterDisk();
report.writeFailure = await writeFailureRecovery();
report.restartMidWrite = restartMidWrite();
report.pacificMidnight = await pacificMidnightTest();
report.compressFreeze = await compressFreezeTest();
console.log(JSON.stringify(report, null, 2));
if (!(report.moving.maxGapMs <= 6000) || !(report.hanging.maxGapMs <= 6000)) process.exit(1);
if (report.weekPages.maxPageMs > 250) process.exit(1);
if (!report.writeFailure.saved.includes(39.2) || report.writeFailure.lost) process.exit(1);
if (!report.restartMidWrite.tornGone || !report.restartMidWrite.points.includes(39.4)) process.exit(1);
if (!report.pacificMidnight.ok) process.exit(1);
if (report.compressFreeze.maxHealthMs > 250) process.exit(1);
