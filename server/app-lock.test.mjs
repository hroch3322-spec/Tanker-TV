import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP_PASS = "fake-app-pass-do-not-use";
const EDITOR_PASS = "fake-editor-pass-do-not-use";

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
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
      // starting
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server did not start");
}

describe("app lock", () => {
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

  async function boot(env = {}) {
    const feed = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ac":[],"features":[]}');
    });
    servers.push(feed);
    const feedPort = await listen(feed);
    const settings = join(mkdtempSync(join(tmpdir(), "atv-lock-")), "local-settings.json");
    writeFileSync(settings, JSON.stringify({ airplanesLiveKey: "fake-lock-key", aircraftPollSeconds: 5, editorPass: EDITOR_PASS }));
    const port = await freePort();
    child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: APP_PASS,
        EDITOR_PASS: EDITOR_PASS,
        PORT: String(port),
        ATV_SETTINGS_FILE: settings,
        ATV_DATA_DIR: mkdtempSync(join(tmpdir(), "atv-lock-data-")),
        ATV_AIRPLANES_LIVE_HEX: `http://127.0.0.1:${feedPort}/v2/hex/`,
        ATV_ADSB_FI: `http://127.0.0.1:${feedPort}/fi/`,
        ATV_ADSB_LOL: `http://127.0.0.1:${feedPort}/lol/`,
        ATV_FIRE_BASE: `http://127.0.0.1:${feedPort}/`,
        ...env,
      },
      stdio: "ignore",
    });
    await waitForHealth(port);
    return port;
  }

  async function signIn(port, password = APP_PASS) {
    const r = await fetch(`http://127.0.0.1:${port}/api/app-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    return { status: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0], setCookie: r.headers.get("set-cookie") || "", body: await r.json() };
  }

  it("refuses every api route and the page while signed out", async () => {
    const port = await boot();
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(await health.json()).toEqual({ ok: true });
    const gets = [
      "/api/aircraft",
      "/api/fires",
      "/api/tfrs",
      "/api/bounds/gacc",
      "/api/bounds/dispatch",
      "/api/reg?n=N473NA",
      "/api/history?hex=a5cd6c",
      "/api/trace?hex=a5cd6c&off=0",
      "/api/suggest",
      "/api/app-auth",
      "/api/no-such-route",
    ];
    for (const path of gets) {
      const r = await fetch(`http://127.0.0.1:${port}${path}`);
      const text = await r.text();
      expect(r.status, path).toBe(401);
      expect(text, path).toContain("Sign in required");
      expect(text, path).not.toContain("a5cd6c");
      expect(text, path).not.toContain(APP_PASS);
      expect(text, path).not.toContain("recorder");
    }
    const posts = [
      ["/api/editor-auth", { password: EDITOR_PASS }],
      ["/api/suggest", { kind: "broken", note: "secret note", how: "here" }],
      ["/api/app-logout", {}],
    ];
    for (const [path, body] of posts) {
      const r = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const text = await r.text();
      if (path === "/api/app-logout") {
        expect(r.status, path).toBe(200);
        expect(text, path).toBe('{"ok":true}');
        continue;
      }
      expect(r.status, path).toBe(401);
      expect(text, path).toContain("Sign in required");
      expect(text, path).not.toContain("secret note");
      expect(text, path).not.toContain(EDITOR_PASS);
    }
    const page = await fetch(`http://127.0.0.1:${port}/?lat=38.8000&lon=-105.0000&fire=Bear`);
    const html = await page.text();
    expect(page.status).toBe(401);
    expect(html).toContain("Sign in");
    expect(html).toContain("lat=38.8000");
    expect(html).not.toContain("Base Finder");
    const asset = await fetch(`http://127.0.0.1:${port}/logo.png`);
    expect(asset.status).toBe(401);
    expect(await asset.text()).toContain("Sign in");
    const manifest = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest`);
    expect(manifest.status).toBe(401);
    expect(await manifest.text()).not.toContain("start_url");
  }, 20000);

  it("rejects a wrong password and limits guesses per visitor", async () => {
    const port = await boot();
    const wrong = await signIn(port, "nope");
    expect(wrong.status).toBe(401);
    for (let i = 0; i < 4; i++) await signIn(port, "nope");
    const blocked = await signIn(port, APP_PASS);
    expect(blocked.status).toBe(429);
    const other = await fetch(`http://127.0.0.1:${port}/api/app-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9" },
      body: JSON.stringify({ password: APP_PASS }),
    });
    expect(other.status).toBe(200);
  }, 20000);

  it("keeps a sign-in across a restart and drops it when the password changes", async () => {
    const port = await boot();
    const signed = await signIn(port);
    expect(signed.status).toBe(200);
    expect(signed.setCookie).toContain("HttpOnly");
    expect(signed.setCookie).toContain("SameSite=Lax");
    expect(signed.setCookie).toContain("Secure");
    expect(signed.setCookie).toContain("Max-Age=7776000");
    const dataDir = child.spawnargs; // unused
    void dataDir;
    const settingsFile = null;
    void settingsFile;
    // Restart on the same port is awkward; check the cookie against a new process with the same password.
    const cookie = signed.cookie;
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    const port2 = await boot();
    const again = await fetch(`http://127.0.0.1:${port2}/api/aircraft`, { headers: { Cookie: cookie } });
    expect(again.status).toBe(200);
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    const port3 = await boot({ ATV_APP_PASSWORD: "different-fake-pass" });
    const stale = await fetch(`http://127.0.0.1:${port3}/api/aircraft`, { headers: { Cookie: cookie } });
    expect(stale.status).toBe(401);
  }, 30000);

  it("stays locked when the production password is missing", async () => {
    const port = await boot({ ATV_APP_PASSWORD: "" });
    const page = await fetch(`http://127.0.0.1:${port}/`);
    const html = await page.text();
    expect(page.status).toBe(503);
    expect(html).toContain("password isn't set up");
    const aircraft = await fetch(`http://127.0.0.1:${port}/api/aircraft`);
    expect(aircraft.status).toBe(401);
    expect(await (await fetch(`http://127.0.0.1:${port}/api/health`)).json()).toEqual({ ok: true });
  }, 20000);

  it("opens a shared link after sign-in, signs out, and still lets the editor in", async () => {
    const port = await boot();
    const form = await fetch(`http://127.0.0.1:${port}/api/app-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: APP_PASS, next: "/?lat=38.8000&lon=-105.0000&fire=Bear" }),
      redirect: "manual",
    });
    expect(form.status).toBe(303);
    expect(form.headers.get("location")).toBe("/?lat=38.8000&lon=-105.0000&fire=Bear");
    const cookie = (form.headers.get("set-cookie") || "").split(";")[0];
    const page = await fetch(`http://127.0.0.1:${port}/?lat=38.8000&lon=-105.0000&fire=Bear`, { headers: { Cookie: cookie } });
    const pageText = await page.text();
    expect(pageText).not.toContain("Enter the app password");
    expect(pageText).not.toContain("Sign in · Tanker TV");
    if (existsSync(join(ROOT, "dist", "index.html"))) {
      expect(page.status).toBe(200);
      expect(page.headers.get("cache-control")).toBe("no-store");
      expect(pageText).toContain("Base Finder");
    }

    const historyNoEditor = await fetch(`http://127.0.0.1:${port}/api/history?hex=a5cd6c`, { headers: { Cookie: cookie } });
    expect(historyNoEditor.status).toBe(401);

    const editor = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ password: EDITOR_PASS }),
    });
    expect(editor.status).toBe(200);
    const token = (await editor.json()).token;
    const history = await fetch(`http://127.0.0.1:${port}/api/history?hex=a5cd6c`, {
      headers: { Cookie: cookie, "X-Editor-Token": token },
    });
    expect(history.status).toBe(200);

    const out = await fetch(`http://127.0.0.1:${port}/api/app-logout`, { method: "POST", headers: { Cookie: cookie } });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie") || "").toContain("Max-Age=0");
    const after = await fetch(`http://127.0.0.1:${port}/api/aircraft`);
    expect(after.status).toBe(401);
    const afterPage = await fetch(`http://127.0.0.1:${port}/?lat=38.8000&lon=-105.0000&fire=Bear`);
    expect(afterPage.status).toBe(401);
    const afterHtml = await afterPage.text();
    expect(afterHtml).toContain("Sign in");
    expect(afterHtml).not.toContain("Base Finder");
  }, 20000);

  it("saves suggestions under ATV_DATA_DIR", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-suggest-data-"));
    const port = await boot({ ATV_DATA_DIR: dataDir });
    const signed = await signIn(port);
    const sent = await fetch(`http://127.0.0.1:${port}/api/suggest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: signed.cookie },
      body: JSON.stringify({ kind: "broken", note: "Lock note", how: "On the sign-in page" }),
    });
    expect(sent.status).toBe(200);
    const file = join(dataDir, "suggestions.jsonl");
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toContain("Lock note");
    expect(existsSync(join(ROOT, "uploads", "suggestions.jsonl"))).toBe(false);
  }, 20000);
});
