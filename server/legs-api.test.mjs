import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pacificDay } from "./recorder.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const HEX = "a5cd6c";

describe("legs api", () => {
  let child = null;
  afterEach(async () => {
    if (child && child.exitCode == null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    child = null;
  });

  async function boot(dataDir) {
    const port = 46000 + Math.floor(Math.random() * 1000);
    child = spawn(process.execPath, ["server/index.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        ATV_PROD: "1",
        ATV_RECORDER: "0",
        ATV_APP_PASSWORD: "fake-app-pass-do-not-use",
        PORT: String(port),
        ATV_DATA_DIR: dataDir,
      },
      stdio: "ignore",
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return port;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("no start");
  }

  it("rebuilds a finished day when points, rules, or the saved file change", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-legs-api-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const t = Date.now() - 2 * 86400000;
    const line = (at, lat, lon, alt) => `${at},${lat},${lon},${alt},,,,,,,,`;
    writeFileSync(join(dataDir, "points", HEX, day + ".pts"), [line(t, 38.81, -104.71, "ground"), line(t + 60000, 38.81, -104.71, 3000), line(t + 20 * 60000, 35.05, -106.61, "ground")].join("\n") + "\n");
    const port = await boot(dataDir);
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    const ask = () => fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=3&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const first = await ask();
    const second = await ask();
    expect(first.days[0].items).toEqual(second.days[0].items);
    const cache = join(dataDir, "legs", HEX, day + ".json");
    writeFileSync(cache, "{bad");
    const rebuilt = await ask();
    expect(rebuilt.days[0].items.length).toBeGreaterThan(0);
    const saved = JSON.parse(readFileSync(cache, "utf8"));
    saved.rulesVersion = "old";
    writeFileSync(cache, JSON.stringify(saved));
    const versioned = await ask();
    expect(versioned.rulesVersion).not.toBe("old");
    writeFileSync(join(dataDir, "points", HEX, day + ".pts"), readFileSync(join(dataDir, "points", HEX, day + ".pts"), "utf8") + line(t + 30 * 60000, 35.05, -106.61, "ground") + "\n");
    const late = await ask();
    expect(late.ok).toBe(true);
    expect(JSON.parse(readFileSync(cache, "utf8")).lastPointT).toBe(t + 30 * 60000);
    const beforeCount = JSON.parse(readFileSync(cache, "utf8")).pointCount;
    writeFileSync(join(dataDir, "points", HEX, day + ".pts"), line(t - 60000, 38.81, -104.71, "ground") + "\n" + readFileSync(join(dataDir, "points", HEX, day + ".pts"), "utf8"));
    const counted = await ask();
    expect(counted.ok).toBe(true);
    expect(JSON.parse(readFileSync(cache, "utf8")).pointCount).toBe(beforeCount + 1);
  }, 20000);

  it("refuses a date that is not real and still shows history when the day file cannot be saved", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-legs-api-"));
    const day = pacificDay(Date.now() - 2 * 86400000);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const t = Date.now() - 2 * 86400000;
    const line = (at, lat, lon, alt) => `${at},${lat},${lon},${alt},,,,,,,,`;
    writeFileSync(join(dataDir, "points", HEX, day + ".pts"), [line(t, 38.81, -104.71, "ground"), line(t + 60000, 38.81, -104.71, 3000), line(t + 20 * 60000, 35.05, -106.61, "ground")].join("\n") + "\n");
    mkdirSync(join(dataDir, "legs", HEX), { recursive: true });
    chmodSync(join(dataDir, "legs", HEX), 0o500);
    const port = await boot(dataDir);
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    const bad = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=1&start=2026-99-99`, { headers: { Cookie: cookie } });
    expect(bad.status).toBe(400);
    const shown = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=1&start=${day}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(shown.ok).toBe(true);
    expect(shown.days[0].items.length).toBeGreaterThan(0);
    expect(existsSync(join(dataDir, "legs", HEX, day + ".json"))).toBe(false);
    chmodSync(join(dataDir, "legs", HEX), 0o700);
  }, 20000);

  it("lists a long unseen leg once, on the day the aircraft was seen again", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-legs-api-"));
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const first = Date.parse("2026-12-23T21:12:00Z");
    const again = Date.parse("2026-12-27T21:12:00Z");
    const line = (at, lat, lon) => `${at},${lat},${lon},ground,,,,,,,,`;
    writeFileSync(join(dataDir, "points", HEX, "2026-12-23.pts"), line(first, 38.8058, -104.7003) + "\n");
    writeFileSync(join(dataDir, "points", HEX, "2026-12-27.pts"), line(again, 35.0402, -106.6091) + "\n");
    const port = await boot(dataDir);
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    const body = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=5&start=2026-12-27`, { headers: { Cookie: cookie } }).then((r) => r.json());
    const unseen = body.days.flatMap((day) => day.items.filter((item) => item.kind === "unseen").map((item) => ({ day: day.day, item })));
    expect(unseen).toHaveLength(1);
    expect(unseen[0].day).toBe("2026-12-27");
    expect(unseen[0].item.from).toBe("COS");
    expect(unseen[0].item.to).toBe("ABQ");
    expect(unseen[0].item.startClock).toContain("Dec 23");
    expect(unseen[0].item.endClock).toContain("Dec 27");
    const quiet = body.days.find((day) => day.day === "2026-12-23");
    expect(quiet.items.some((item) => item.kind === "unseen")).toBe(false);
  }, 20000);

  it("says airborne now only while the last position is fresh", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-legs-api-"));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    const now = Date.now();
    const line = (at, lat, lon, alt) => `${at},${lat},${lon},${alt},,,,,,,,`;
    writeFileSync(join(dataDir, "points", HEX, today + ".pts"), [line(now - 120000, 38.81, -104.71, "ground"), line(now - 30000, 38.81, -104.71, 4000)].join("\n") + "\n");
    const port = await boot(dataDir);
    const login = await fetch(`http://127.0.0.1:${port}/api/app-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "fake-app-pass-do-not-use" }) });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    const fresh = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=1&start=${today}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(fresh.days[0].items.some((item) => item.kind === "leg" && item.to === "airborne now")).toBe(true);
    writeFileSync(join(dataDir, "points", HEX, today + ".pts"), [line(now - 20 * 60000, 38.81, -104.71, "ground"), line(now - 15 * 60000, 38.81, -104.71, 4000)].join("\n") + "\n");
    const stale = await fetch(`http://127.0.0.1:${port}/api/legs?hex=${HEX}&days=1&start=${today}`, { headers: { Cookie: cookie } }).then((r) => r.json());
    expect(stale.days[0].items.some((item) => item.kind === "leg" && item.to === "signal lost")).toBe(true);
    expect(stale.days[0].items.some((item) => item.to === "airborne now")).toBe(false);
  }, 20000);
});
