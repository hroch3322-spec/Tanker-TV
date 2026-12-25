import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_KEY = "fake-key-cap-do-not-use";
const FAKE_PASS = "fake-editor-pass-do-not-use";
const BUILTIN = JSON.parse(readFileSync(join(ROOT, "src/data/fleet.json"), "utf8"))
  .map((row) => String(row.h || "").toLowerCase())
  .filter((hex) => /^[0-9a-f]{6}$/.test(hex));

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

function junkHexes(count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push((0x100000 + i).toString(16).padStart(6, "0"));
  return out.filter((hex) => !BUILTIN.includes(hex));
}

describe("extra hex cap", () => {
  const children = [];
  const servers = [];
  const junk = [];

  afterEach(async () => {
    while (children.length) {
      const child = children.pop();
      await new Promise((resolve) => {
        if (!child || child.exitCode != null) return resolve();
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
      });
    }
    while (servers.length) await closeServer(servers.pop());
    while (junk.length) unlinkSync(junk.pop());
  });

  async function boot(clock) {
    const paths = [];
    const feed = createServer((req, res) => {
      const url = String(req.url || "");
      if (!url.startsWith("/v2/hex/")) {
        res.writeHead(404);
        res.end();
        return;
      }
      // A 6,000-hex address is long enough that a real feed would reject it.
      if (url.length > 2500) {
        res.writeHead(414);
        res.end("too long");
        return;
      }
      paths.push(url);
      const body = '{"ac":[{"hex":"a5cd6c"}]}';
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);
    });
    servers.push(feed);
    const feedPort = await listen(feed);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-cap-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: FAKE_KEY, aircraftPollSeconds: 1 }));
    junk.push(settings);
    const env = {
      ...process.env,
      ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
      ATV_SETTINGS_FILE: settings,
      EDITOR_PASS: FAKE_PASS,
      ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
      ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
      ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
      ATV_RECORDER: "0",
    };
    if (clock) env.ATV_CLOCK_FILE = clock;
    const port = await freePort();
    env.PORT = String(port);
    const child = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env, stdio: "ignore" });
    children.push(child);
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (r.ok) break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    const login = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: FAKE_PASS }),
    }).then((r) => r.json());
    return { port, paths, token: login.token };
  }

  function requestedHexes(path) {
    return path.slice("/v2/hex/".length).split(",").filter(Boolean);
  }

  async function ask(port, hexes, token) {
    const headers = token ? { "X-Editor-Token": token } : {};
    const r = await fetch(`http://127.0.0.1:${port}/api/aircraft?hexes=${hexes.join(",")}`, { headers });
    return { status: r.status, body: await r.json() };
  }

  it("ignores 6,000 junk hexes without the editor password and keeps tracking", async () => {
    const { port, paths } = await boot();
    const junkList = junkHexes(6000);
    const first = await ask(port, junkList);
    expect(first.status).toBe(200);
    expect(first.body.ok).toBe(true);
    expect(first.body.untrackedReason).toBe("password");
    expect(paths.length).toBe(1);
    const got = requestedHexes(paths[0]);
    for (const hex of BUILTIN) expect(got).toContain(hex);
    expect(got.some((hex) => junkList.includes(hex))).toBe(false);
    expect(paths[0].length).toBeLessThan(2500);

    await new Promise((resolve) => setTimeout(resolve, 1200));
    const again = await ask(port, junkList);
    expect(again.status).toBe(200);
    expect(again.body.ok).toBe(true);
    expect(paths.length).toBeGreaterThan(1);
    const later = requestedHexes(paths[paths.length - 1]);
    for (const hex of BUILTIN) expect(later).toContain(hex);
  }, 20000);

  it("accepts at most 50 extra hexes with the password and still requests every built-in hex", async () => {
    const { port, paths, token } = await boot();
    const junkList = junkHexes(6000);
    const first = await ask(port, junkList, token);
    expect(first.status).toBe(200);
    expect(first.body.ok).toBe(true);
    expect(first.body.untrackedReason).toBe("cap");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const again = await ask(port, junkList, token);
    expect(again.body.ok).toBe(true);
    const later = requestedHexes(paths[paths.length - 1]);
    for (const hex of BUILTIN) expect(later).toContain(hex);
    const extras = later.filter((hex) => !BUILTIN.includes(hex));
    expect(extras.length).toBeLessThanOrEqual(50);
    expect(later.length).toBeLessThanOrEqual(400);
    expect(paths.every((path) => path.length < 2500)).toBe(true);
  }, 20000);

  it("still returns positions after repeated invalid editor tokens", async () => {
    const { port, paths } = await boot();
    const extra = "abc123";
    for (let i = 0; i < 6; i++) {
      const answer = await ask(port, [extra], "not-a-session");
      expect(answer.status).toBe(200);
      expect(answer.body.ok).toBe(true);
      expect(answer.body.editorLocked).toBe(true);
      expect(answer.body.untrackedReason).toBe("password");
    }
    const normal = await ask(port, []);
    expect(normal.status).toBe(200);
    expect(normal.body.ok).toBe(true);
    expect(paths.length).toBeGreaterThan(0);
    expect(requestedHexes(paths[0])).not.toContain(extra);
  }, 20000);

  it("drops an extra hex after 30 minutes unless an approved editor asks again", async () => {
    const clock = join(mkdtempSync(join(tmpdir(), "atv-cap-clock-")), "clock.txt");
    const start = Date.now();
    writeFileSync(clock, String(start));
    junk.push(clock);
    const { port, paths, token } = await boot(clock);
    const extra = "abc123";
    const added = await ask(port, [extra], token);
    expect(added.body.ok).toBe(true);
    writeFileSync(clock, String(start + 1500));
    await ask(port, [extra], token);
    expect(requestedHexes(paths[paths.length - 1])).toContain(extra);

    writeFileSync(clock, String(start + 31 * 60 * 1000));
    const later = await ask(port, []);
    expect(later.body.ok).toBe(true);
    const got = requestedHexes(paths[paths.length - 1]);
    expect(got).not.toContain(extra);
    for (const hex of BUILTIN) expect(got).toContain(hex);
  }, 20000);
});
