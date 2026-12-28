import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRecorder, decodePoint, encodePoint, pacificDay } from "./recorder.mjs";

const HEX = "a5cd6c";

function settings(extra = {}) {
  return {
    retainDays: 365,
    eventLiveDays: 8,
    archiveRetainDays: 365,
    diskCheckEveryMs: 600000,
    historyMaxDays: 4,
    cleanupEveryMs: 1,
    fireEveryMs: 300000,
    tfrEveryMs: 600000,
    memoryHoldMs: 600000,
    diskWarnPercent: 85,
    stateEveryMs: 30000,
    futureSlackMs: 30000,
    repeatWindowMs: 2000,
    groundMoveFt: 25,
    parkedEveryMs: 300000,
    feetPerNm: 6076.12,
    ...extra,
  };
}

function writeDay(dataDir, hex, day, line) {
  mkdirSync(join(dataDir, "points", hex), { recursive: true });
  writeFileSync(join(dataDir, "points", hex, day + ".pts"), line);
}

describe("year of history", () => {
  it("keeps 7, 30, and 364 day tracks and deletes a 367 day track", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-"));
    const now = Date.now();
    for (const age of [7, 30, 364, 367]) {
      const day = pacificDay(now - age * 86400000);
      writeDay(dataDir, HEX, day, `${now - age * 86400000},39,-105,1000,,,,,,,,\n`);
    }
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.cleanup();
    for (const age of [7, 30, 364]) {
      const day = pacificDay(now - age * 86400000);
      expect(existsSync(join(dataDir, "points", HEX, day + ".pts")), String(age)).toBe(true);
    }
    const gone = pacificDay(now - 367 * 86400000);
    expect(existsSync(join(dataDir, "points", HEX, gone + ".pts"))).toBe(false);
  });

  it("reads old lines and new squawk lines", () => {
    const oldLine = "1,39,-105,1000,,,,,,,,";
    const neu = encodePoint({ t: 2, lat: 39, lon: -105, alt_baro: 1000, squawk: "1200" });
    expect(decodePoint(oldLine, HEX).squawk).toBeUndefined();
    expect(decodePoint(neu, HEX).squawk).toBe("1200");
  });

  it("opens only the day files around the dates asked for", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-read-"));
    const now = Date.parse("2026-12-28T20:00:00Z");
    for (let age = 0; age < 20; age++) {
      const day = pacificDay(now - age * 86400000);
      writeDay(dataDir, HEX, day, `${now - age * 86400000},39,-105,1000,,,,,,,,\n`);
    }
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    const from = now - 2 * 3600000;
    const to = now;
    const points = recorder.readHistory(HEX, from, to);
    expect(points.length).toBeGreaterThan(0);
    const opened = recorder.historyFiles();
    expect(opened.length).toBeLessThanOrEqual(3);
    expect(opened.length).toBeLessThan(10);
  });

  it("archives a 60 day fire, TFR, and perimeter and still answers for that date after restart", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-ev-"));
    const now = Date.parse("2026-12-28T20:00:00Z");
    const past = now - 60 * 86400000;
    const writeEvents = (name, id) => {
      writeFileSync(
        join(dataDir, name),
        JSON.stringify({ t: past, id, op: "upsert", data: { n: id }, hash: "h" }) + "\n",
      );
    };
    mkdirSync(dataDir, { recursive: true });
    writeEvents("fires.jsonl", "fire-60");
    writeEvents("tfrs.jsonl", "tfr-60");
    writeEvents("perimeters.jsonl", "peri-60");
    const recorder = createRecorder({
      dataDir,
      settings: settings({ eventLiveDays: 8 }),
      nowMs: () => now,
      rosterHexes: [HEX],
    });
    recorder.openStorage();
    recorder.cleanup();
    const again = createRecorder({ dataDir, settings: settings({ eventLiveDays: 8 }), nowMs: () => now, rosterHexes: [HEX] });
    again.openStorage();
    expect(again.activeAt("fires", past).some((row) => row.n === "fire-60")).toBe(true);
    expect(again.activeAt("tfrs", past).some((row) => row.n === "tfr-60")).toBe(true);
    expect(again.activeAt("perimeters", past).some((row) => row.n === "peri-60")).toBe(true);
    expect(readdirSync(join(dataDir, "archives", "fires")).some((name) => name.endsWith(".jsonl.gz"))).toBe(true);
  });

  it("loses nothing and doubles nothing if archive saving stops partway", () => {
    const steps = ["read", "write", "verified", "archived", "live-rewritten"];
    for (const stopAt of steps) {
      const dataDir = mkdtempSync(join(tmpdir(), "atv-year-crash-"));
      const now = Date.parse("2026-12-28T20:00:00Z");
      const past = now - 60 * 86400000;
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(join(dataDir, "fires.jsonl"), JSON.stringify({ t: past, id: "fire-60", op: "upsert", data: { n: "fire-60" }, hash: "h" }) + "\n");
      const crashing = createRecorder({
        dataDir,
        settings: settings(),
        nowMs: () => now,
        rosterHexes: [HEX],
        onArchiveStep(step) {
          if (step === stopAt) throw new Error("crash " + step);
        },
      });
      crashing.openStorage();
      try {
        crashing.cleanup();
      } catch {
        // crash
      }
      const recovered = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
      recovered.openStorage();
      recovered.cleanup();
      const rows = recovered.activeAt("fires", past).filter((row) => row.n === "fire-60");
      expect(rows, stopAt).toHaveLength(1);
    }
  });
});
