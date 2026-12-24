import { spawn } from "node:child_process";
import { createServer } from "node:http";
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

  it("shares one limit across password checks and never blocks aircraft updates", async () => {
    feed = createServer((_req, res) => {
      const body = '{"ac":[{"hex":"a5cd6c"}]}';
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);
    });
    const feedPort = await listen(feed);
    const port = await freePort();
    child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        PORT: String(port),
        EDITOR_PASS: FAKE_PASS,
        ATV_ADSB_FI: `http://127.0.0.1:${feedPort}/fi/`,
        ATV_ADSB_LOL: `http://127.0.0.1:${feedPort}/lol/`,
      },
      stdio: "ignore",
    });
    await waitForHealth(port);

    const authStatuses = [];
    for (let i = 0; i < 300; i++) {
      const r = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `203.0.113.${i % 250}`,
        },
        body: JSON.stringify({ password: "wrong-password" }),
      });
      authStatuses.push(r.status);
    }
    const checked = authStatuses.filter((status) => status === 401).length;
    const refused = authStatuses.filter((status) => status === 429).length;
    console.log(`editor-auth wrong guesses checked=${checked} refused=${refused}`);
    expect(checked).toBe(5);
    expect(refused).toBe(295);

    const suggest = await fetch(`http://127.0.0.1:${port}/api/suggest`, {
      headers: { "x-atv-pass": "wrong-password", "X-Forwarded-For": "198.51.100.9" },
    });
    expect(suggest.status).toBe(429);

    const aircraft = await fetch(`http://127.0.0.1:${port}/api/aircraft?hexes=abc123`, {
      headers: { "X-Editor-Pass": "wrong-password" },
    });
    const body = await aircraft.json();
    expect(aircraft.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.ac)).toBe(true);

    const normal = await fetch(`http://127.0.0.1:${port}/api/aircraft`);
    const normalBody = await normal.json();
    expect(normal.status).toBe(200);
    expect(normalBody.ok).toBe(true);
  }, 30000);
});
