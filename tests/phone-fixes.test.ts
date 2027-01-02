import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startTestServer } from "../server/test-server.mjs";
import { makeFile, toKml } from "../src/lib/legFile";
import type { TrackPoint } from "../src/lib/trackView";

const CHROME = ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((path) => existsSync(path));
const ROOT = new URL("..", import.meta.url).pathname;
const T = Date.parse("2026-12-27T21:28:00Z");

function point(i: number, extra: Partial<TrackPoint> = {}): TrackPoint {
  return { t: T + i * 20000, lat: 38.8 + i / 1000, lon: -104.7, ground: false, gs: 120, altFt: 7000, heightFt: 800, groundFt: 6000, ...extra };
}

describe("phone fixes", () => {
  type Proc = { kill: (signal?: string) => void; exitCode: number | null; once: (event: string, fn: (...args: unknown[]) => void) => void };
  let child: Proc | null = null;
  let chrome: ChildProcess | null = null;

  afterEach(async () => {
    if (chrome && chrome.exitCode == null) {
      chrome.kill("SIGTERM");
      await new Promise((resolve) => chrome?.once("exit", () => resolve(undefined)));
    }
    chrome = null;
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child?.once("exit", () => resolve(undefined)));
    }
    child = null;
  });

  async function boot() {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-phone-"));
    const started = await startTestServer({
      cwd: ROOT,
      env: { ...process.env, ATV_RECORDER: "0", ATV_APP_PASSWORD: "fake-app-pass-do-not-use", EDITOR_PASS: "fake-editor-pass-do-not-use", ATV_SETTINGS_FILE: "/nonexistent", ATV_DATA_DIR: dataDir, ATV_TERRAIN_URL: "http://127.0.0.1:9/t", ATV_ADSB_FI: "http://127.0.0.1:9/", ATV_ADSB_LOL: "http://127.0.0.1:9/" },
    });
    child = started.child as Proc;
    return started.port;
  }

  async function open(port: number, width: number, height: number) {
    const profile = mkdtempSync(join(tmpdir(), "atv-phone-chrome-"));
    chrome = spawn(CHROME!, ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "about:blank"], { stdio: "ignore" });
    const ready = Date.now() + 15000;
    let debugPort = 0;
    while (Date.now() < ready) {
      try {
        debugPort = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
        if (debugPort) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    const pages = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
    const page = pages.find((row: { type: string }) => row.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let id = 0;
    type Cdp = { result?: { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string } }; root?: { nodeId: number }; nodeId?: number }; exceptionDetails?: { exception?: { description?: string } } };
    const pending = new Map<number, (msg: Cdp) => void>();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) pending.get(msg.id)!(msg);
    };
    function send(method: string, params: Record<string, unknown> = {}) {
      const n = ++id;
      ws.send(JSON.stringify({ id: n, method, params }));
      return new Promise<Cdp>((resolve) => pending.set(n, resolve));
    }
    async function evalExpr(expression: string) {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.result?.exceptionDetails) throw new Error(result.result.exceptionDetails.exception?.description || "eval");
      return result.result?.result?.value;
    }
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      if (await evalExpr(`!!document.getElementById("password") || !!document.getElementById("suggestBtn")`)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (await evalExpr(`!!document.getElementById("password")`)) {
      await evalExpr(`document.getElementById("password").value = "fake-app-pass-do-not-use"; document.querySelector("form").submit(); true`);
    }
    const appUntil = Date.now() + 15000;
    while (Date.now() < appUntil) {
      if (await evalExpr(`typeof document.getElementById("suggestBtn")?.onclick === "function"`)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    return { evalExpr, send, close: () => ws.close() };
  }

  it.skipIf(!CHROME)("keeps the Suggestions and Editor boxes on the screen", async () => {
    const port = await boot();
    for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1300, 800]] as const) {
      const page = await open(port, width, height);
      const boxes = await page.evalExpr(`(() => {
        document.getElementById("suggestBtn").click();
        const suggest = document.getElementById("suggestBox").getBoundingClientRect();
        document.getElementById("suggestBtn").click();
        document.getElementById("mEdit").click();
        const editor = document.getElementById("editorGate").getBoundingClientRect();
        const hits = document.getElementById("fireHits").getBoundingClientRect();
        return {
          suggest: { left: suggest.left, right: suggest.right, top: suggest.top, bottom: suggest.bottom },
          editor: { left: editor.left, right: editor.right },
          width: window.innerWidth,
          height: window.innerHeight,
          hitsHidden: document.getElementById("fireHits").hidden,
          hitsLeft: hits.left,
        };
      })()`) as { suggest: { left: number; right: number }; editor: { left: number; right: number }; width: number };
      expect(boxes.suggest.left).toBeGreaterThanOrEqual(12);
      expect(boxes.suggest.right).toBeLessThanOrEqual(boxes.width - 12);
      expect(boxes.editor.left).toBeGreaterThanOrEqual(12);
      expect(boxes.editor.right).toBeLessThanOrEqual(boxes.width - 12);
      page.close();
      if (chrome && chrome.exitCode == null) {
        chrome.kill("SIGTERM");
        await new Promise((resolve) => chrome?.once("exit", () => resolve(undefined)));
      }
      chrome = null;
    }
  }, 40000);

  it.skipIf(!CHROME)("lets Send stay reachable when the Suggestions box is taller than the screen", async () => {
    const port = await boot();
    const page = await open(port, 390, 420);
    const seen = await page.evalExpr(`(() => {
      document.getElementById("suggestBtn").click();
      const box = document.getElementById("suggestBox");
      box.scrollTop = box.scrollHeight;
      const send = document.getElementById("sugSend").getBoundingClientRect();
      const rect = box.getBoundingClientRect();
      return { left: rect.left, right: rect.right, sendTop: send.top, sendBottom: send.bottom, height: window.innerHeight, scroll: box.scrollHeight > box.clientHeight };
    })()`) as { left: number; right: number; sendTop: number; sendBottom: number; height: number };
    expect(seen.left).toBeGreaterThanOrEqual(12);
    expect(seen.right).toBeLessThanOrEqual(390 - 12);
    expect(seen.sendBottom).toBeLessThanOrEqual(seen.height - 12);
    expect(seen.sendTop).toBeGreaterThanOrEqual(0);
    page.close();
  }, 20000);

  it.skipIf(!CHROME)("draws ground and Not seen on the history graph", async () => {
    const port = await boot();
    const ground = { ground: true, heightFt: null, altFt: null, gs: 0 };
    const points = [
      point(0, ground),
      point(1, { heightFt: 400 }),
      point(2, { heightFt: 1200 }),
      point(3, { heightFt: 300 }),
      point(4, ground),
      point(5, ground),
      point(6, { heightFt: 500 }),
      point(7, { t: T + 7 * 20000 + 40000, heightFt: 900 }),
    ];
    const file = makeFile("leg", "2026-12-27", { id: "T-85", reg: "N1TEST", type: "S-2T" }, [{
      ok: true, hex: "a00001", open: false, kind: "leg", day: "2026-12-27", start: points[0].t, end: points[points.length - 1].t,
      minutes: 3, feet: null, from: "AAA", to: "BBB", zone: "America/Denver", zoneShort: "MST", startClock: "2:28 PM", endClock: "2:31 PM",
      startLabel: "AAA", endLabel: "BBB", aboutStart: false, aboutEnd: false, gap: true, landingNotSeen: false, takeoffNotSeen: false,
      heightsUnavailable: false, fire: null, points,
    }]);
    const kmlPath = join(mkdtempSync(join(tmpdir(), "atv-phone-kml-")), "practice.kml");
    writeFileSync(kmlPath, toKml(file));
    const page = await open(port, 390, 844);
    await page.send("DOM.enable");
    const doc = await page.send("DOM.getDocument", { depth: 1 });
    const node = await page.send("DOM.querySelector", { nodeId: doc.result!.root!.nodeId, selector: "#legFileInput" });
    await page.send("DOM.setFileInputFiles", { nodeId: node.result!.nodeId, files: [kmlPath] });
    const until = Date.now() + 10000;
    let chart: { lines: { stroke: string; dash: string | null; points: string }[]; cursor: boolean; dot: boolean } | null = null;
    while (Date.now() < until) {
      chart = await page.evalExpr(`(() => {
        const svg = document.querySelector("#heightChart svg");
        if (!svg) return null;
        const lines = [...svg.querySelectorAll("polyline")].map((line) => ({
          stroke: line.getAttribute("stroke"),
          dash: line.getAttribute("stroke-dasharray"),
          points: line.getAttribute("points"),
        }));
        return { lines, cursor: !!svg.querySelector("#chartCursor"), dot: !!svg.querySelector("#chartDot") };
      })()`) as { lines: { stroke: string; dash: string | null; points: string }[]; cursor: boolean; dot: boolean } | null;
      if (chart?.lines?.length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(chart?.cursor).toBe(true);
    expect(chart?.dot).toBe(true);
    expect(chart!.lines.some((line) => line.stroke === "#000000" && line.points.includes(","))).toBe(true);
    expect(chart!.lines.some((line) => line.stroke === "#888888" && line.dash === "4 6")).toBe(true);
    const groundYs = chart!.lines
      .filter((line) => line.stroke === "#000000")
      .flatMap((line) => line.points.split(" ").map((pair) => Number(pair.split(",")[1])));
    const base = Math.max(...groundYs);
    expect(chart!.lines.some((line) => {
      if (line.stroke !== "#000000") return false;
      const ys = line.points.split(" ").map((pair: string) => Number(pair.split(",")[1]));
      return ys.some((y: number, index: number) => index > 0 && y === base && ys[index - 1] === base);
    })).toBe(true);
    page.close();
  }, 25000);
});
