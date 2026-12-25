import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { createRecorder, encodePoint, pacificDay } from "./recorder.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HEX = "a5cd6c";
const HEX2 = "a5d123";
const FAKE_KEY = "fake-key-guard-do-not-use";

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

async function waitFor(fn, ms = 12000) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timed out");
}

describe("recorder stays up", () => {
  const children = [];
  const servers = [];

  afterEach(async () => {
    while (children.length) {
      const child = children.pop();
      if (child.exitCode == null) child.kill("SIGTERM");
    }
    while (servers.length) await closeServer(servers.pop());
  });

  async function boot(dataDir, ac) {
    const hits = [];
    const feed = createServer((req, res) => {
      if (String(req.url || "").startsWith("/v2/hex/")) hits.push(Date.now());
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ now: Date.now(), ac: ac || [] , features: [] }));
    });
    servers.push(feed);
    const feedPort = await listen(feed);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-guard-set-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 }));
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
        ATV_RECORDER_SETTINGS: join(ROOT, "server", "recorder-settings.test.json"),
      },
      stdio: "ignore",
    });
    children.push(child);
    await waitFor(async () => {
      try {
        return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok;
      } catch {
        return false;
      }
    });
    return { port, child, hits };
  }

  it("keeps polling when one finished day cannot be compressed", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-guard-one-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    for (const hex of [HEX, HEX2]) {
      mkdirSync(join(dataDir, "points", hex), { recursive: true });
      writeFileSync(join(dataDir, "points", hex, day + ".pts"), encodePoint({ t: Date.now() - 2 * 86400000, lat: 39, lon: -105, alt_baro: 1000 }) + "\n");
    }
    mkdirSync(join(dataDir, "points", HEX, day + ".pts.gz.tmp"), { recursive: true });
    const ctx = await boot(dataDir, [{ hex: HEX, lat: 39.2, lon: -105, alt_baro: 8000, seen_pos: 0 }]);
    await waitFor(() => ctx.hits.length >= 2);
    await waitFor(() => existsSync(join(dataDir, "points", HEX2, day + ".pts.gz")));
    const health = await fetch(`http://127.0.0.1:${ctx.port}/api/health`).then((r) => r.json());
    expect(ctx.child.exitCode).toBeNull();
    expect(health.ok).toBe(true);
    expect(health.recorder.error).toBeTruthy();
    expect(existsSync(join(dataDir, "points", HEX, day + ".pts"))).toBe(true);
  }, 20000);

  it("keeps polling when the points folder is unreadable and then comes back", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-guard-dir-"));
    mkdirSync(join(dataDir, "points"), { recursive: true });
    chmodSync(join(dataDir, "points"), 0o000);
    const ctx = await boot(dataDir, [{ hex: HEX, lat: 39.3, lon: -105, alt_baro: 8000, seen_pos: 0 }]);
    await new Promise((r) => setTimeout(r, 2500));
    expect(ctx.child.exitCode).toBeNull();
    expect(ctx.hits.length).toBeGreaterThanOrEqual(2);
    chmodSync(join(dataDir, "points"), 0o755);
    await waitFor(() => existsSync(join(dataDir, "points", HEX)));
    expect((await fetch(`http://127.0.0.1:${ctx.port}/api/health`)).ok).toBe(true);
  }, 20000);

  it("skips a future position and keeps the next good ones", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-guard-future-"));
    const now = Date.now();
    const recorder = createRecorder({
      dataDir,
      nowMs: () => now,
      rosterHexes: [HEX],
    });
    recorder.openStorage();
    recorder.recordAircraft({
      ok: true,
      stale: false,
      now,
      ac: [{ hex: HEX, lat: 39.0, lon: -105, alt_baro: 8000, seen_pos: 0 }],
    });
    recorder.recordAircraft({
      ok: true,
      stale: false,
      now: now + 6 * 3600 * 1000,
      ac: [{ hex: HEX, lat: 40.0, lon: -105, alt_baro: 8000, seen_pos: 0 }],
    });
    recorder.recordAircraft({
      ok: true,
      stale: false,
      now: now + 5000,
      ac: [{ hex: HEX, lat: 39.1, lon: -105, alt_baro: 8000, seen_pos: 0 }],
    });
    expect(recorder.health().futureSkipped).toBe(1);
    expect(recorder.readHistory(HEX).map((p) => p.lat)).toEqual([39.0, 39.1]);
  });

  it("renames a damaged archive to .bad and keeps serving history", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-guard-bad-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    writeFileSync(join(dataDir, "points", HEX, day + ".pts.gz"), "not-gzip");
    writeFileSync(
      join(dataDir, "points", HEX, day + ".pts"),
      encodePoint({ t: Date.now() - 2 * 86400000, lat: 38.8, lon: -105, alt_baro: 1000 }) + "\n",
    );
    const recorder = createRecorder({ dataDir, nowMs: Date.now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.compressNextFinishedDay();
    expect(existsSync(join(dataDir, "points", HEX, day + ".pts.gz.bad"))).toBe(true);
    expect(recorder.health().badArchives.length).toBe(1);
    expect(recorder.readHistory(HEX).some((p) => p.lat === 38.8)).toBe(true);
  });
});

describe("full disk", () => {
  it("keeps the server up and polling when the data disk is full", async () => {
    const mount = mkdtempSync(join(tmpdir(), "atv-full-"));
    const mounted = await new Promise((resolve) => {
      const child = spawn("sudo", ["-n", "mount", "-t", "tmpfs", "-o", "size=256k", "tmpfs", mount], { stdio: "ignore" });
      child.on("error", () => resolve(false));
      child.on("exit", (code) => resolve(code === 0));
    });
    if (!mounted) return;
    writeFileSync(join(mount, "fill"), Buffer.alloc(250 * 1024));
    const hits = [];
    const feed = createServer((req, res) => {
      if (String(req.url || "").startsWith("/v2/hex/")) hits.push(Date.now());
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ now: Date.now(), ac: [{ hex: HEX, lat: 39.4, lon: -105, alt_baro: 7000, seen_pos: 0 }], features: [] }));
    });
    const feedPort = await listen(feed);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-full-set-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 }));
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
        ATV_DATA_DIR: mount,
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
        ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
        ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
        ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
        ATV_PERIMETER_URL: `http://127.0.0.1:${feedPort}/perim`,
        ATV_TFR_WFS: `http://127.0.0.1:${feedPort}/tfr`,
        ATV_TFR_LIST: `http://127.0.0.1:${feedPort}/tfr-list`,
        ATV_RECORDER_SETTINGS: join(ROOT, "server", "recorder-settings.test.json"),
      },
      stdio: "ignore",
    });
    try {
      await waitFor(async () => {
        try {
          return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok;
        } catch {
          return false;
        }
      });
      await new Promise((r) => setTimeout(r, 3500));
      expect(child.exitCode).toBeNull();
      expect(hits.length).toBeGreaterThanOrEqual(2);
      const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
      expect(health.ok).toBe(true);
      expect(health.recorder.error).toBeTruthy();
    } finally {
      child.kill("SIGTERM");
      await closeServer(feed);
      spawn("sudo", ["-n", "umount", mount], { stdio: "ignore" });
    }
  }, 20000);
});
