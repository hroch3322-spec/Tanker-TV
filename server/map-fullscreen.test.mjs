import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startTestServer } from "./test-server.mjs";

const CHROME = ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) => existsSync(path));
const ROOT = new URL("..", import.meta.url).pathname;

describe("map full screen", () => {
  let child = null;
  let chrome = null;

  afterEach(async () => {
    if (chrome && chrome.exitCode == null) {
      chrome.kill("SIGTERM");
      await new Promise((resolve) => chrome.once("exit", resolve));
    }
    chrome = null;
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    child = null;
  });

  async function boot() {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-full-"));
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: { ...process.env, ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app-pass-do-not-use", EDITOR_PASS: "fake-editor-pass-do-not-use", ATV_SETTINGS_FILE: "/nonexistent", ATV_DATA_DIR: dataDir, ATV_TERRAIN_URL: "http://127.0.0.1:9/t", ATV_ADSB_FI: "http://127.0.0.1:9/", ATV_ADSB_LOL: "http://127.0.0.1:9/" },
    }));
    return port;
  }

  async function open(port) {
    const profile = mkdtempSync(join(tmpdir(), "atv-full-chrome-"));
    chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "about:blank"], { stdio: "ignore" });
    const ready = Date.now() + 15000;
    let debugPort = 0;
    while (Date.now() < ready) {
      try {
        debugPort = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
        if (debugPort) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    const version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json());
    const pages = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
    const page = pages.find((row) => row.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg);
    };
    function send(method, params = {}) {
      const n = ++id;
      ws.send(JSON.stringify({ id: n, method, params }));
      return new Promise((resolve) => pending.set(n, resolve));
    }
    async function evalExpr(expression) {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.result?.exceptionDetails) throw new Error(result.result.exceptionDetails.exception?.description || "eval");
      return result.result?.result?.value;
    }
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      if (await evalExpr(`!!document.getElementById("password") || !!document.getElementById("mapFull")`)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (await evalExpr(`!!document.getElementById("password")`)) {
      await evalExpr(`document.getElementById("password").value = "fake-app-pass-do-not-use"; document.querySelector("form").submit(); true`);
      const mapUntil = Date.now() + 15000;
      while (Date.now() < mapUntil) {
        if (await evalExpr(`!!document.getElementById("mapFull")`)) break;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    return { evalExpr, send, close: () => ws.close() };
  }

  it("shows the full screen button under the layers button", async () => {
    const port = await boot();
    const page = await open(port);
    const info = await page.evalExpr(`(() => {
      const btn = document.getElementById("mapFull");
      const layers = document.querySelector(".leaflet-control-layers");
      const b = btn.getBoundingClientRect();
      const l = layers.getBoundingClientRect();
      return { label: btn.getAttribute("aria-label"), w: Math.round(b.width), h: Math.round(b.height), below: b.top >= l.bottom - 1, editor: !!document.querySelector("#edBaseMap #mapFull") };
    })()`);
    expect(info.label).toBe("Make map full screen");
    expect(info.w).toBeGreaterThanOrEqual(44);
    expect(info.h).toBeGreaterThanOrEqual(44);
    expect(info.below).toBe(true);
    expect(info.editor).toBe(false);
    page.close();
  });

  it("falls back to filling the window when browser full screen is off", async () => {
    const port = await boot();
    const page = await open(port);
    await page.evalExpr(`(() => {
      Object.defineProperty(document, "fullscreenEnabled", { configurable: true, get: () => false });
      HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("off"));
      return true;
    })()`);
    await page.evalExpr(`document.getElementById("mapFull").click(); true`);
    await new Promise((r) => setTimeout(r, 300));
    const on = await page.evalExpr(`(() => {
      const map = document.getElementById("mapEl").getBoundingClientRect();
      return { label: document.getElementById("mapFull").getAttribute("aria-label"), fill: document.body.classList.contains("mapfill"), wide: Math.round(map.width) >= window.innerWidth - 2, native: !!document.fullscreenElement };
    })()`);
    expect(on.label).toBe("Back to normal size");
    expect(on.fill).toBe(true);
    expect(on.native).toBe(false);
    expect(on.wide).toBe(true);
    await page.evalExpr(`history.back(); true`);
    await new Promise((r) => setTimeout(r, 300));
    const off = await page.evalExpr(`({ label: document.getElementById("mapFull").getAttribute("aria-label"), fill: document.body.classList.contains("mapfill"), href: location.pathname })`);
    expect(off.label).toBe("Make map full screen");
    expect(off.fill).toBe(false);
    expect(off.href).toBe("/");
    await page.evalExpr(`document.getElementById("mapFull").click(); true`);
    await new Promise((r) => setTimeout(r, 250));
    await page.evalExpr(`document.getElementById("mapFull").click(); true`);
    await new Promise((r) => setTimeout(r, 300));
    const again = await page.evalExpr(`({ label: document.getElementById("mapFull").getAttribute("aria-label"), fill: document.body.classList.contains("mapfill"), href: location.pathname })`);
    expect(again.label).toBe("Make map full screen");
    expect(again.fill).toBe(false);
    expect(again.href).toBe("/");
    page.close();
  });
});
