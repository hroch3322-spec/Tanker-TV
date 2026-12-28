import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
  }, 20000);
});
