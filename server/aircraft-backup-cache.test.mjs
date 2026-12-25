import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_KEY = "fake-key-backup-do-not-use";

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function freePort() {
  const server = createServer();
  return listen(server).then(async (port) => {
    await closeServer(server);
    return port;
  });
}

async function waitForHealth(port) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("server did not start");
}

function stopApp(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode != null) return resolve();
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode == null) child.kill("SIGKILL");
    }, 2000);
  });
}

describe("backup feed cache", () => {
  const children = [];
  const servers = [];
  const junk = [];

  afterEach(async () => {
    while (children.length) await stopApp(children.pop());
    while (servers.length) await closeServer(servers.pop());
    while (junk.length) unlinkSync(junk.pop());
  });

  it("reuses a good public answer for 30 seconds while airplanes.live is down", async () => {
    const publicHits = [];
    const live = createServer((req, res) => {
      res.writeHead(503);
      res.end("down");
    });
    const pub = createServer((req, res) => {
      const url = String(req.url || "");
      if (url.startsWith("/fi/") || url.startsWith("/lol/")) publicHits.push(url.slice(0, 4));
      const body = '{"ac":[{"hex":"a5cd6c"}]}';
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);
    });
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-backup-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 5 }));
    junk.push(settings);
    const clock = join(mkdtempSync(join(tmpdir(), "atv-backup-clock-")), "clock.txt");
    const start = Date.now();
    writeFileSync(clock, String(start));
    junk.push(clock);
    const port = await freePort();
    const child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        PORT: String(port),
        ATV_SETTINGS_FILE: settings,
        ATV_CLOCK_FILE: clock,
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${livePort}/v2/hex/`,
        ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
        ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
        ATV_RECORDER: "0",
      },
      stdio: "ignore",
    });
    children.push(child);
    await waitForHealth(port);

    let staleFalse = 0;
    for (let sec = 0; sec <= 40; sec++) {
      writeFileSync(clock, String(start + sec * 1000));
      const r = await fetch(`http://127.0.0.1:${port}/api/aircraft`);
      const body = await r.json();
      expect(body.ok).toBe(true);
      if (body.stale === false) staleFalse += 1;
      expect(body.source).not.toBe("api.airplanes.live");
    }
    console.log(`backup requests over 40 seconds: ${publicHits.length}`);
    expect(publicHits.length).toBeGreaterThanOrEqual(2);
    expect(publicHits.length).toBeLessThanOrEqual(3);
    expect(staleFalse).toBe(41);
  }, 30000);

  it("waits before retrying public feeds that are down", async () => {
    const publicHits = [];
    const pub = createServer((req, res) => {
      const url = String(req.url || "");
      if (url.startsWith("/fi/") || url.startsWith("/lol/")) publicHits.push(url.slice(0, 4));
      res.writeHead(503);
      res.end("down");
    });
    servers.push(pub);
    const publicPort = await listen(pub);
    const port = await freePort();
    const child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        PORT: String(port),
        ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
        ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
        ATV_RECORDER: "0",
      },
      stdio: "ignore",
    });
    children.push(child);
    await waitForHealth(port);
    for (let i = 0; i < 100; i++) {
      await fetch(`http://127.0.0.1:${port}/api/aircraft`);
    }
    console.log(`backup requests for 100 page requests with feeds down: ${publicHits.length}`);
    expect(publicHits.length).toBe(2);
  }, 30000);

  it("marks every answer stale when every feed is down", async () => {
    const live = createServer((_req, res) => {
      res.writeHead(503);
      res.end("down");
    });
    const pub = createServer((_req, res) => {
      res.writeHead(503);
      res.end("down");
    });
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-backup-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 }));
    junk.push(settings);
    const port = await freePort();
    const child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        PORT: String(port),
        ATV_SETTINGS_FILE: settings,
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${livePort}/v2/hex/`,
        ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
        ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
        ATV_RECORDER: "0",
      },
      stdio: "ignore",
    });
    children.push(child);
    await waitForHealth(port);
    // Seed nothing. First answer has no snapshot, later answers stay failed.
    const flags = [];
    for (let i = 0; i < 5; i++) {
      const body = await fetch(`http://127.0.0.1:${port}/api/aircraft`).then((r) => r.json());
      flags.push(body.ok === false || body.stale === true);
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }
    expect(flags.every(Boolean)).toBe(true);
  }, 20000);
});
