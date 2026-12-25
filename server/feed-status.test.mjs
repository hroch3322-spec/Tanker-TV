import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_KEY = "fake-key-feed-do-not-use";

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

describe("fleet feed status", () => {
  let child = null;
  const servers = [];

  afterEach(async () => {
    if (child && child.exitCode == null) {
      await new Promise((resolve) => {
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
      });
    }
    child = null;
    while (servers.length) await closeServer(servers.pop());
  });

  async function boot(env) {
    const port = await freePort();
    child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: { ...process.env, ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use", ATV_RECORDER: "0", PORT: String(port), ...env },
      stdio: "ignore",
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (r.ok) return port;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    throw new Error("server did not start");
  }

  it("warns when the key is missing and does not put the key in health", async () => {
    const pub = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ac":[]}');
    });
    servers.push(pub);
    const publicPort = await listen(pub);
    const port = await boot({
      AIRPLANES_LIVE_KEY: "",
      ATV_SETTINGS_FILE: join(tmpdir(), "missing-atv-feed-settings.json"),
      ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
    });
    const aircraft = await fetch(`http://127.0.0.1:${port}/api/aircraft`).then((r) => r.json());
    expect(aircraft.feedWarning).toBe("No airplanes.live key is set. Using a backup feed.");
    expect(aircraft.feed).toBeTruthy();
    const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.text());
    expect(health).not.toContain(FAKE_KEY);
    expect(health).not.toContain("AIRPLANES_LIVE_KEY");
  }, 20000);

  it("warns when airplanes.live is failing and a backup is in use", async () => {
    const live = createServer((_req, res) => {
      res.writeHead(503);
      res.end("down");
    });
    const pub = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ac":[]}');
    });
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-feed-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 5 }));
    const port = await boot({
      ATV_SETTINGS_FILE: settings,
      AIRPLANES_LIVE_KEY: "",
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${livePort}/v2/hex/`,
      ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
    });
    const aircraft = await fetch(`http://127.0.0.1:${port}/api/aircraft`).then((r) => r.json());
    expect(aircraft.source).not.toBe("api.airplanes.live");
    expect(aircraft.feedWarning).toBe("airplanes.live is failing. Using a backup feed.");
    const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.text());
    expect(health).not.toContain(FAKE_KEY);
  }, 20000);
});
