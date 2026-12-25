import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_KEY = "fake-key-retry-do-not-use";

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

describe("airplanes.live Retry-After", () => {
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

  it("makes no more airplanes.live requests for 20 seconds after a 30-second Retry-After", async () => {
    let liveHits = 0;
    const live = createServer((req, res) => {
      if (String(req.url || "").startsWith("/v2/hex/") && req.headers["user-agent"] === "TankerTV") liveHits += 1;
      res.writeHead(429, { "Retry-After": "30", "Content-Type": "application/json" });
      res.end('{"error":"slow down"}');
    });
    const pub = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ac":[]}');
    });
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-retry-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 }));
    const port = await freePort();
    child = spawn(process.execPath, ["server/index.mjs"], {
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
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (r.ok) break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    await fetch(`http://127.0.0.1:${port}/api/aircraft`);
    expect(liveHits).toBe(1);
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      await fetch(`http://127.0.0.1:${port}/api/aircraft`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    console.log(`airplanes.live requests during 20 seconds after Retry-After: ${liveHits}`);
    expect(liveHits).toBe(1);
  }, 40000);
});
