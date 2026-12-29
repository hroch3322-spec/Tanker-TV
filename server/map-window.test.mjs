import { spawn } from "node:child_process";
import { startTestServer } from "./test-server.mjs";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CHROME = ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((path) => existsSync(path));

const ROOT = new URL("..", import.meta.url).pathname;

describe("MAP window buttons", () => {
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
    const dataDir = mkdtempSync(join(tmpdir(), "atv-map-"));
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "",
        NODE_ENV: "development",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        EDITOR_PASS: "fake-editor-pass-do-not-use",
        ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12",
        ATV_AIRPLANES_LIVE_HEX: "http://127.0.0.1:9/v2/hex/",
        ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
        ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
        ATV_DATA_DIR: dataDir,
      },
    }));
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return port;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("no start");
  }

  async function openEditor(port) {
    let debugPort = 0;
    const profile = mkdtempSync(join(tmpdir(), "atv-map-chrome-"));
    chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "about:blank"], { stdio: "ignore" });
    chrome.on("error", () => {});
    const ready = Date.now() + 15000;
    let version = null;
    while (Date.now() < ready) {
      try {
        // Chrome picks its own free port and writes it into the profile.
        debugPort = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
        if (!debugPort) throw new Error("no port yet");
        version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json());
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    if (!version) throw new Error("chrome");
    const browser = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      browser.onopen = resolve;
      browser.onerror = reject;
    });
    let bid = 0;
    const pendingBrowser = new Map();
    browser.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pendingBrowser.has(msg.id)) pendingBrowser.get(msg.id)(msg);
    };
    function bsend(method, params = {}) {
      const n = ++bid;
      browser.send(JSON.stringify({ id: n, method, params }));
      return new Promise((resolve) => pendingBrowser.set(n, resolve));
    }
    const created = await bsend("Target.createTarget", { url: "about:blank" });
    const pages = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
    const page = pages.find((row) => row.id === created.result.targetId);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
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
    await new Promise((r) => setTimeout(r, 1500));
    if (await evalExpr("!!document.querySelector('#password')")) {
      await evalExpr(`(() => { document.querySelector('#password').value='fake-app-pass-do-not-use'; document.querySelector('form button, button[type=submit]').click(); })()`);
      await new Promise((r) => setTimeout(r, 1500));
    }
    await evalExpr(`document.getElementById('mEdit').click()`);
    await new Promise((r) => setTimeout(r, 300));
    await evalExpr(`(() => { document.getElementById('edPass').value='fake-editor-pass-do-not-use'; document.getElementById('editorGate').requestSubmit(); })()`);
    await new Promise((r) => setTimeout(r, 1200));
    await evalExpr(`(() => { const name=document.getElementById('edName'); name.value='Pat'; name.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    return { evalExpr, ws, browser };
  }

  async function waitForSave(page) {
    const deadline = Date.now() + 8000;
    let last = "";
    while (Date.now() < deadline) {
      last = await page.evalExpr(`({toast: document.getElementById('edToast')?.textContent || '', err: document.getElementById('edErr')?.textContent || ''})`);
      if (/Saved/.test(last.toast)) return;
      if (last.err) throw new Error(last.err);
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error("save did not finish: " + JSON.stringify(last));
  }

  async function openRecord(page, kind, key) {
    await page.evalExpr(kind === "base" ? `document.getElementById('edBases').click()` : `document.getElementById('edFleet').click()`);
    await new Promise((r) => setTimeout(r, 250));
    await page.evalExpr(`(() => { const q=document.getElementById('edQ'); q.value=${JSON.stringify(key)}; q.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await new Promise((r) => setTimeout(r, 300));
    await page.evalExpr(`document.querySelector('[data-edkey="${key}"]').click()`);
    await new Promise((r) => setTimeout(r, 400));
  }

  it.skipIf(!CHROME)("adds and removes a MAP window without dropping the typed aircraft or base fields", async () => {
    const port = await boot();
    const page = await openEditor(port);

    await openRecord(page, "fleet", "T-10");
    const aircraftRowsBefore = await page.evalExpr(`document.querySelectorAll('#edForm [data-mp]').length`);
    expect(aircraftRowsBefore).toBe(1);
    await page.evalExpr(`(() => { const owner=document.querySelector('#edForm [data-f="o"]'); owner.value='Map owner'; owner.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-mpadd]').click(); })()`);
    await new Promise((r) => setTimeout(r, 300));
    const aircraftAfterAdd = await page.evalExpr(`({rows: document.querySelectorAll('#edForm [data-mp]').length, owner: document.querySelector('#edForm [data-f="o"]').value})`);
    expect(aircraftAfterAdd.rows).toBe(2);
    expect(aircraftAfterAdd.owner).toBe("Map owner");
    await page.evalExpr(`(() => { const row=document.querySelectorAll('#edForm [data-mp]')[1]; row.querySelector('[data-mpfrom]').value='2027-01-05'; row.querySelector('[data-mpto]').value='2027-11-30'; row.querySelector('[data-mpfrom]').dispatchEvent(new Event('input',{bubbles:true})); row.querySelector('[data-mpto]').dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#edForm [data-mp] [data-mpdel]').click(); })()`);
    await new Promise((r) => setTimeout(r, 300));
    const aircraftAfterRemove = await page.evalExpr(`({rows: document.querySelectorAll('#edForm [data-mp]').length, from: document.querySelector('#edForm [data-mpfrom]').value, to: document.querySelector('#edForm [data-mpto]').value, owner: document.querySelector('#edForm [data-f="o"]').value})`);
    expect(aircraftAfterRemove).toEqual({ rows: 1, from: "2027-01-05", to: "2027-11-30", owner: "Map owner" });
    await page.evalExpr(`document.getElementById('edSave').click()`);
    await waitForSave(page);

    await openRecord(page, "base", "ABI");
    const baseRowsBefore = await page.evalExpr(`document.querySelectorAll('#edForm [data-mp]').length`);
    expect(baseRowsBefore).toBe(1);
    await page.evalExpr(`(() => { const name=document.querySelector('#edForm [data-f="n"]'); name.value='Map base'; name.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-mpadd]').click(); })()`);
    await new Promise((r) => setTimeout(r, 300));
    const baseAfterAdd = await page.evalExpr(`({rows: document.querySelectorAll('#edForm [data-mp]').length, name: document.querySelector('#edForm [data-f="n"]').value})`);
    expect(baseAfterAdd.rows).toBe(2);
    expect(baseAfterAdd.name).toBe("Map base");
    await page.evalExpr(`(() => { const row=document.querySelectorAll('#edForm [data-mp]')[1]; row.querySelector('[data-mpfrom]').value='2027-01-05'; row.querySelector('[data-mpto]').value='2027-11-30'; row.querySelector('[data-mpfrom]').dispatchEvent(new Event('input',{bubbles:true})); row.querySelector('[data-mpto]').dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#edForm [data-mp] [data-mpdel]').click(); })()`);
    await new Promise((r) => setTimeout(r, 300));
    const baseAfterRemove = await page.evalExpr(`({rows: document.querySelectorAll('#edForm [data-mp]').length, from: document.querySelector('#edForm [data-mpfrom]').value, to: document.querySelector('#edForm [data-mpto]').value, name: document.querySelector('#edForm [data-f="n"]').value})`);
    expect(baseAfterRemove).toEqual({ rows: 1, from: "2027-01-05", to: "2027-11-30", name: "Map base" });
    await page.evalExpr(`document.getElementById('edSave').click()`);
    await waitForSave(page);

    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    const roster = await fetch(`http://127.0.0.1:${port}/api/roster`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(roster.fleet.find((row) => row.id === "T-10").o).toBe("Map owner");
    expect(roster.fleet.find((row) => row.id === "T-10").mp).toEqual([["2027-01-05", "2027-11-30"]]);
    expect(roster.bases.find((row) => row.c === "ABI").n).toBe("Map base");
    expect(roster.bases.find((row) => row.c === "ABI").mp).toEqual([["2027-01-05", "2027-11-30"]]);
    page.ws.close();
    page.browser.close();
  }, 60000);
});
