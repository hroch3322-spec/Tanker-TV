import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_KEY = "fake-key-stale-do-not-use";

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

function feedServer(state) {
  return createServer((req, res) => {
    const url = String(req.url || "");
    const ours = url.startsWith("/v2/hex/") || url.startsWith("/fi/") || url.startsWith("/lol/");
    if (!ours) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (state.down) {
      res.writeHead(503, { "Content-Type": "text/plain" });
      res.end("down");
      return;
    }
    const body = '{"ac":[{"hex":"a5cd6c","lat":1,"lon":2}]}';
    res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
    res.end(body);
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
  return spawn(process.execPath, ["server/index.mjs"], {
    cwd: ROOT,
    env: { ...process.env, ...env, ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use", ATV_RECORDER: "0" },
    stdio: "ignore",
  });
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

async function aircraft(port) {
  const r = await fetch(`http://127.0.0.1:${port}/api/aircraft`);
  const body = await r.json();
  return { status: r.status, body };
}

describe("aircraft stale answers", () => {
  const children = [];
  const servers = [];
  const junk = [];
  let clockFile = "";

  afterEach(async () => {
    while (children.length) await stopApp(children.pop());
    while (servers.length) await closeServer(servers.pop());
    while (junk.length) unlinkSync(junk.pop());
    clockFile = "";
  });

  async function boot(feeds, fakeClock) {
    const live = feedServer(feeds.live);
    const pub = feedServer(feeds.pub);
    servers.push(live, pub);
    const livePort = await listen(live);
    const publicPort = await listen(pub);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-stale-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 5 }));
    junk.push(settings);
    const env = {
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${livePort}/v2/hex/`,
      ATV_ADSB_FI: `http://127.0.0.1:${publicPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${publicPort}/lol/`,
    };
    if (fakeClock) {
      clockFile = join(mkdtempSync(join(tmpdir(), "atv-stale-clock-")), "clock.txt");
      writeFileSync(clockFile, String(Date.now()));
      junk.push(clockFile);
      env.ATV_CLOCK_FILE = clockFile;
    }
    const port = await freePort();
    const child = startApp({
      PORT: String(port),
      ATV_SETTINGS_FILE: settings,
      ...env,
    });
    children.push(child);
    await waitForHealth(port);
    return port;
  }

  it("marks every answer stale after a failed request, once a second for 20 seconds", async () => {
    const feeds = { live: { down: false }, pub: { down: false } };
    const port = await boot(feeds);
    const first = await aircraft(port);
    expect(first.body.ok).toBe(true);
    expect(first.body.stale).toBe(false);

    feeds.live.down = true;
    feeds.pub.down = true;
    // The next poll is what fails. Answers after that must all warn.
    await new Promise((resolve) => setTimeout(resolve, 5200));
    const failed = await aircraft(port);
    expect(failed.body.stale).toBe(true);

    const staleFlags = [];
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const answer = await aircraft(port);
      staleFlags.push(answer.body.stale === true);
      expect(answer.body.ok).toBe(true);
      expect(Array.isArray(answer.body.ac)).toBe(true);
    }
    console.log(`stale answers in 20 checks: ${staleFlags.filter(Boolean).length}/20`);
    expect(staleFlags.every(Boolean)).toBe(true);
  }, 45000);

  it("does not call a fresh public-feed answer stale just because airplanes.live failed", async () => {
    const feeds = { live: { down: true }, pub: { down: false } };
    const port = await boot(feeds);
    const first = await aircraft(port);
    expect(first.body.ok).toBe(true);
    expect(first.body.source).not.toBe("api.airplanes.live");
    expect(first.body.stale).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 1000));
    const again = await aircraft(port);
    expect(again.body.ok).toBe(true);
    expect(again.body.stale).toBe(false);
    expect(again.body.source).toBe(first.body.source);
  }, 20000);

  it("stops returning the old snapshot as good data after 15 minutes", async () => {
    const feeds = { live: { down: false }, pub: { down: false } };
    const port = await boot(feeds, true);
    const first = await aircraft(port);
    expect(first.body.ok).toBe(true);
    expect(first.body.ac.length).toBeGreaterThan(0);

    feeds.live.down = true;
    feeds.pub.down = true;
    const started = Number(await (await import("node:fs/promises")).readFile(clockFile, "utf8"));
    writeFileSync(clockFile, String(started + 16 * 60 * 1000));
    const late = await aircraft(port);
    expect(late.body.ok).toBe(false);
    expect(late.body.stale).toBe(false);
    expect(late.body.ac).toEqual([]);
  }, 20000);
});
