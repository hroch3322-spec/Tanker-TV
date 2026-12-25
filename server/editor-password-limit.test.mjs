import "./test-fetch.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_PASS = "fake-editor-pass-do-not-use";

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

async function login(port, password) {
  const r = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  return { status: r.status, body: await r.json() };
}

describe("editor password limit", () => {
  let child = null;
  let feed = null;

  afterEach(async () => {
    if (child && child.exitCode == null) {
      await new Promise((resolve) => {
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
      });
    }
    child = null;
    if (feed) await closeServer(feed);
    feed = null;
  });

  async function boot(settingsPath, clockPath) {
    feed = createServer((_req, res) => {
      const body = '{"ac":[{"hex":"a5cd6c"}]}';
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);
    });
    const feedPort = await listen(feed);
    const port = await freePort();
    const env = {
      ...process.env,
      EDITOR_PASS: "",
      ATV_PROD: "1",
      ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
      PORT: String(port),
      ATV_SETTINGS_FILE: settingsPath,
      ATV_ADSB_FI: `http://127.0.0.1:${feedPort}/fi/`,
      ATV_ADSB_LOL: `http://127.0.0.1:${feedPort}/lol/`,
      ATV_RECORDER: "0",
    };
    if (clockPath) env.ATV_CLOCK_FILE = clockPath;
    child = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env, stdio: "ignore" });
    await waitForHealth(port);
    return port;
  }

  function settingsFile(password) {
    const path = join(mkdtempSync(join(tmpdir(), "atv-editor-")), "local-settings.json");
    writeFileSync(path, JSON.stringify({ editorPass: password }));
    return path;
  }

  it("ends an old session when the password changes, without counting a guess", async () => {
    const settings = settingsFile(FAKE_PASS);
    const port = await boot(settings);
    const signedIn = await login(port, FAKE_PASS);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.token).toMatch(/^[0-9a-f]{64}$/);

    writeFileSync(settings, JSON.stringify({ editorPass: "another-fake-pass" }));
    const aircraft = await fetch(`http://127.0.0.1:${port}/api/aircraft?hexes=abc123`, {
      headers: { "X-Editor-Token": signedIn.body.token },
    });
    const body = await aircraft.json();
    expect(aircraft.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.editorLocked).toBe(true);

    const suggest = await fetch(`http://127.0.0.1:${port}/api/suggest`, {
      headers: { "X-Editor-Token": signedIn.body.token },
    });
    const suggestBody = await suggest.json();
    expect(suggest.status).toBe(401);
    expect(suggestBody.error).toBe("Editor locked, sign in again");

    const stillOpen = await login(port, "another-fake-pass");
    expect(stillOpen.status).toBe(200);
  }, 20000);

  it("does not stay locked after one wrong guess per minute for 10 minutes", async () => {
    const settings = settingsFile(FAKE_PASS);
    const clock = join(mkdtempSync(join(tmpdir(), "atv-editor-clock-")), "clock.txt");
    const start = Date.now();
    writeFileSync(clock, String(start));
    const port = await boot(settings, clock);
    for (let minute = 0; minute < 10; minute++) {
      writeFileSync(clock, String(start + minute * 60_000));
      const attempt = await login(port, "wrong-password");
      expect(attempt.status).toBe(401);
    }
    writeFileSync(clock, String(start + 10 * 60_000));
    const ok = await login(port, FAKE_PASS);
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
  }, 20000);

  it("refuses 300 fast wrong guesses and keeps a signed-in browser working", async () => {
    const settings = settingsFile(FAKE_PASS);
    const port = await boot(settings);
    const signedIn = await login(port, FAKE_PASS);
    expect(signedIn.body.token).toBeTruthy();

    const statuses = [];
    for (let i = 0; i < 300; i++) {
      const attempt = await login(port, "wrong-password");
      statuses.push(attempt.status);
    }
    const checked = statuses.filter((status) => status === 401).length;
    const refused = statuses.filter((status) => status === 429).length;
    console.log(`editor-auth wrong guesses checked=${checked} refused=${refused}`);
    expect(checked).toBe(5);
    expect(refused).toBe(295);

    const aircraft = await fetch(`http://127.0.0.1:${port}/api/aircraft?hexes=abc123`, {
      headers: { "X-Editor-Token": signedIn.body.token },
    });
    const body = await aircraft.json();
    expect(aircraft.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.editorLocked).toBeUndefined();

    const suggest = await fetch(`http://127.0.0.1:${port}/api/suggest`, {
      headers: { "X-Editor-Token": signedIn.body.token },
    });
    expect(suggest.status).toBe(200);
  }, 30000);
});
