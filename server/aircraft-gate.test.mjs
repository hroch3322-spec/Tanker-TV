import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_KEY = "fake-key-gate-do-not-use";

function tempSettings(body) {
  const path = join(mkdtempSync(join(tmpdir(), "atv-gate-")), "local-settings.json");
  writeFileSync(path, JSON.stringify(body));
  return path;
}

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

function jsonServer(onHit) {
  return createServer((req, res) => {
    onHit(req);
    const body = '{"ac":[]}';
    setTimeout(() => {
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
      res.end(body);
    }, 40);
  });
}

async function waitForHealth(port) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("server did not start");
}

function startApp(env) {
  const child = spawn(process.execPath, ["server/index.mjs"], {
    cwd: ROOT,
    env: { ...process.env, ...env, ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use", ATV_RECORDER: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  child.output = () => output.replaceAll(FAKE_KEY, "[redacted]");
  return child;
}

function stopApp(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode != null) {
      resolve();
      return;
    }
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode == null) child.kill("SIGKILL");
    }, 2000);
  });
}

async function aircraft(port, hex, pass) {
  const url = `http://127.0.0.1:${port}/api/aircraft?force=1&hexes=${hex}`;
  const r = await fetch(url, { headers: pass ? { "X-Editor-Token": pass } : {} });
  return r.json();
}

async function burst(port, users, ms, hexBase) {
  const end = Date.now() + ms;
  await Promise.all(
    Array.from({ length: users }, async (_, n) => {
      let i = 0;
      while (Date.now() < end) {
        const hex = (hexBase + n * 30 + (i % 30)).toString(16).padStart(6, "0");
        try {
          await aircraft(port, hex);
        } catch {
          // A dropped request is not a feed call.
        }
        i += 1;
      }
    }),
  );
}

function gapsMs(times) {
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  return gaps;
}

describe("aircraft feed gate", () => {
  const children = [];
  const servers = [];
  const settingsFiles = [];

  afterEach(async () => {
    while (children.length) await stopApp(children.pop());
    while (servers.length) await closeServer(servers.pop());
    while (settingsFiles.length) unlinkSync(settingsFiles.pop());
  });

  it("keeps force=1 and new hexes on the normal airplanes.live poll", async () => {

    const liveTimes = [];
    let liveNow = 0;
    let liveMax = 0;
    const livePaths = [];
    const live = jsonServer((req) => {
      if (!String(req.url || "").startsWith("/v2/hex/")) return;
      if (req.headers["user-agent"] !== "TankerTV") return;
      liveNow += 1;
      liveMax = Math.max(liveMax, liveNow);
      liveTimes.push(Date.now());
      livePaths.push(String(req.url));
      req.on("close", () => {
        liveNow -= 1;
      });
    });
    const publicHits = [];
    const pub = jsonServer((req) => {
      const url = String(req.url || "");
      if (url.startsWith("/fi/") || url.startsWith("/lol/")) publicHits.push(url);
    });
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);

    const settings = tempSettings({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 5 });
    settingsFiles.push(settings);

    const port = await freePort();
    const child = startApp({
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      EDITOR_PASS: "fake-editor-pass-do-not-use",
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${livePort}/v2/hex/`,
      ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
    });
    children.push(child);
    await waitForHealth(port);

    await burst(port, 12, 3500, 0xa10000);
    await new Promise((resolve) => setTimeout(resolve, 200));

    const burstCount = liveTimes.length;
    const burstGaps = gapsMs(liveTimes);
    console.log(
      `airplanes.live burst: requests=${burstCount} shortest_gap_ms=${burstGaps.length ? Math.min(...burstGaps) : "none"} max_simultaneous=${liveMax}`,
    );
    expect(burstCount).toBe(1);
    expect(liveMax).toBe(1);
    expect(publicHits.length).toBe(0);

    await new Promise((resolve) => setTimeout(resolve, 5200));
    const login = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "fake-editor-pass-do-not-use" }),
    }).then((r) => r.json());
    await aircraft(port, "abcdee", login.token);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(liveTimes.length).toBe(2);
    expect(livePaths[1]).toContain("abcdee");
    expect(liveTimes[1] - liveTimes[0]).toBeGreaterThanOrEqual(1100);
  }, 30000);

  it("keeps airplanes.live requests a little more than 1 second apart when the poll is 1 second", async () => {

    const liveTimes = [];
    let liveNow = 0;
    let liveMax = 0;
    const live = jsonServer((req) => {
      if (!String(req.url || "").startsWith("/v2/hex/")) return;
      if (req.headers["user-agent"] !== "TankerTV") return;
      liveNow += 1;
      liveMax = Math.max(liveMax, liveNow);
      liveTimes.push(Date.now());
      req.on("close", () => {
        liveNow -= 1;
      });
    });
    const pub = jsonServer(() => {});
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);

    const settings = tempSettings({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 });
    settingsFiles.push(settings);

    const port = await freePort();
    const child = startApp({
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${livePort}/v2/hex/`,
      ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
    });
    children.push(child);
    await waitForHealth(port);

    await burst(port, 12, 4200, 0xb10000);
    await new Promise((resolve) => setTimeout(resolve, 200));

    const gaps = gapsMs(liveTimes);
    const shortest = gaps.length ? Math.min(...gaps) : null;
    console.log(
      `airplanes.live 1s poll: requests=${liveTimes.length} shortest_gap_ms=${shortest} max_simultaneous=${liveMax} gaps_ms=${gaps.join(",")}`,
    );
    expect(liveTimes.length).toBeGreaterThan(1);
    expect(shortest).toBeGreaterThanOrEqual(1100);
    expect(liveMax).toBe(1);
  }, 30000);

  it("does not let force=1 or new hexes skip the 30-second public-feed cache", async () => {

    const publicHits = [];
    const pub = jsonServer((req) => {
      const url = String(req.url || "");
      if (url.startsWith("/fi/") || url.startsWith("/lol/")) publicHits.push(url);
    });
    servers.push(pub);
    const publicPort = await listen(pub);

    const port = await freePort();
    const child = startApp({
      PORT: String(port),
      ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
    });
    children.push(child);
    await waitForHealth(port);

    await burst(port, 10, 1500, 0xc10000);
    console.log(`public-feed burst: requests=${publicHits.length}`);
    expect(publicHits.length).toBe(1);
  }, 20000);
});
