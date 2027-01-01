import { startTestServer } from "./test-server.mjs";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import fleet from "../src/data/fleet.json" with { type: "json" };

const ROOT = new URL("..", import.meta.url).pathname;
const PASS = "fake-app-pass-do-not-use";
const t85 = fleet.find((row) => row.id === "T-85");
const t10 = fleet.find((row) => row.id === "T-10");

describe("last seen endpoint", () => {
  let child = null;

  afterEach(async () => {
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    child = null;
  });

  async function boot(dataDir) {
    let port;
    ({ child, port } = await startTestServer({
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: PASS,
        EDITOR_PASS: "fake-editor-pass-do-not-use",
        ATV_TERRAIN_URL: "http://127.0.0.1:9/terrarium/12",
        ATV_AIRPLANES_LIVE_HEX: "http://127.0.0.1:9/v2/hex/",
        ATV_ADSB_FI: "http://127.0.0.1:9/fi/",
        ATV_ADSB_LOL: "http://127.0.0.1:9/lol/",
        ATV_DATA_DIR: dataDir,
      },
    }));
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return port;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("no start");
  }

  async function signIn(port) {
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: PASS }),
    });
    return (login.headers.get("set-cookie") || "").split(";")[0];
  }

  function seed(dataDir, points) {
    writeFileSync(join(dataDir, "state.json"), JSON.stringify({ lastSave: Date.now(), lastByHex: points }));
  }

  it("refuses a signed-out request", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-"));
    const port = await boot(dataDir);
    const res = await fetch(`http://127.0.0.1:${port}/api/last-seen`);
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("Sign in required");
  }, 20000);

  it("returns the same parked places after a restart", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-"));
    const seenAt = Date.now() - 3600000;
    seed(dataDir, {
      [t85.h]: { t: seenAt, lat: 33.734, lon: -117.023, alt_baro: "ground", hex: t85.h },
      [t10.h]: { t: seenAt, lat: 38.813333, lon: -104.711667, alt_baro: "ground", hex: t10.h },
    });
    const port = await boot(dataDir);
    const cookie = await signIn(port);
    const first = await fetch(`http://127.0.0.1:${port}/api/last-seen`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const t85row = first.rows.find((row) => row.id === "T-85");
    const t10row = first.rows.find((row) => row.id === "T-10");
    const roster = await fetch(`http://127.0.0.1:${port}/api/roster`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(first.rows).toHaveLength(roster.fleet.length);
    expect(t85row.status).toBe("parked");
    expect(t85row.code).toBe("HMT");
    expect(t10row.status).toBe("parked");
    expect(t10row.code).toBe("COS");
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    child = null;
    const again = await boot(dataDir);
    const cookie2 = await signIn(again);
    const second = await fetch(`http://127.0.0.1:${again}/api/last-seen`, { headers: { Cookie: cookie2 } }).then((r) => r.json());
    expect(second.rows.find((row) => row.id === "T-85")).toMatchObject({ status: "parked", code: "HMT", t: seenAt });
    expect(second.rows.find((row) => row.id === "T-10")).toMatchObject({ status: "parked", code: "COS", t: seenAt });
  }, 25000);

  it("picks up a base added in the editor and drops a removed aircraft", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-"));
    const seenAt = Date.now() - 600000;
    seed(dataDir, {
      [t10.h]: { t: seenAt, lat: 39.1, lon: -105.2, alt_baro: "ground", hex: t10.h },
    });
    const port = await boot(dataDir);
    const cookie = await signIn(port);
    const before = await fetch(`http://127.0.0.1:${port}/api/last-seen`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(before.rows.find((row) => row.id === "T-10").base).toBe(false);
    const auth = await fetch(`http://127.0.0.1:${port}/api/editor-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ password: "fake-editor-pass-do-not-use" }),
    });
    const token = (await auth.json()).token;
    const headers = { "Content-Type": "application/json", Cookie: cookie, "X-Editor-Token": token };
    const added = await fetch(`http://127.0.0.1:${port}/api/roster/save`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        kind: "base",
        key: "ZZZ",
        version: 0,
        name: "Pat",
        record: { c: "ZZZ", n: "New Field", la: 39.1, lo: -105.2, el: 6000, g: "RMCC", v: false, l: true, m: false },
        pilotsPlanes: 1,
      }),
    });
    expect(added.status).toBe(200);
    const afterBase = await fetch(`http://127.0.0.1:${port}/api/last-seen`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(afterBase.rows.find((row) => row.id === "T-10")).toMatchObject({ status: "parked", code: "ZZZ", base: true });
    const removed = await fetch(`http://127.0.0.1:${port}/api/roster/remove`, {
      method: "POST",
      headers,
      body: JSON.stringify({ kind: "fleet", key: "T-10", version: 0, name: "Pat", pilotsPlanes: 1 }),
    });
    expect(removed.status).toBe(200);
    const afterRemove = await fetch(`http://127.0.0.1:${port}/api/last-seen`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(afterRemove.rows.some((row) => row.id === "T-10")).toBe(false);
  }, 25000);
});
