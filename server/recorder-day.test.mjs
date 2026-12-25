import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createRecorder, encodePoint, pacificDay } from "./recorder.mjs";

const HEX = "a5cd6c";

function settings() {
  return {
    groundMoveFt: 25,
    parkedEveryMs: 300000,
    repeatWindowMs: 2000,
    perimeterEveryMs: 900000,
    perimeterRetryMs: 300000,
    perimeterSimplifyFt: 300,
    perimeterPageSize: 2000,
    retainDays: 7,
    cleanupEveryMs: 3600000,
    fireEveryMs: 300000,
    tfrEveryMs: 600000,
    memoryHoldMs: 600000,
    diskWarnPercent: 85,
    stateEveryMs: 30000,
    feetPerNm: 6076.12,
  };
}

function point(t, lat, extra = {}) {
  return { hex: HEX, t, lat, lon: -105, alt_baro: 12000, seen_pos: 0, ...extra };
}

describe("pacific day files", () => {
  it("puts 11:30 PM and 12:30 AM Pacific in different day files", () => {
    const late = Date.parse("2026-12-25T07:30:00.000Z"); // 11:30 PM PST Dec 24
    const early = Date.parse("2026-12-25T08:30:00.000Z"); // 12:30 AM PST Dec 25
    expect(pacificDay(late)).toBe("2026-12-24");
    expect(pacificDay(early)).toBe("2026-12-25");

    const dataDir = mkdtempSync(join(tmpdir(), "atv-land-"));
    let now = early;
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.recordAircraft({ ok: true, stale: false, now: late, ac: [point(late, 39.1, { alt_baro: "ground", gs: 0 })] });
    recorder.recordAircraft({ ok: true, stale: false, now: early, ac: [point(early, 39.2, { alt_baro: "ground", gs: 0 })] });
    expect(existsSync(join(dataDir, "points", HEX, "2026-12-24.pts"))).toBe(true);
    expect(existsSync(join(dataDir, "points", HEX, "2026-12-25.pts"))).toBe(true);
    const history = recorder.readHistory(HEX);
    expect(history.map((p) => p.t)).toEqual([late, early]);
  });

  it("uses Pacific dates across both daylight saving changes", () => {
    // Spring forward: 2026-03-08 02:00 PST becomes 03:00 PDT.
    expect(pacificDay(Date.parse("2026-03-08T09:30:00.000Z"))).toBe("2026-03-08"); // 1:30 AM PST
    expect(pacificDay(Date.parse("2026-03-08T10:30:00.000Z"))).toBe("2026-03-08"); // 3:30 AM PDT
    // Fall back: 2026-11-01 02:00 PDT becomes 01:00 PST.
    expect(pacificDay(Date.parse("2026-11-01T08:30:00.000Z"))).toBe("2026-11-01"); // 1:30 AM PDT
    expect(pacificDay(Date.parse("2026-11-01T09:30:00.000Z"))).toBe("2026-11-01"); // 1:30 AM PST
    expect(pacificDay(Date.parse("2026-11-01T07:30:00.000Z"))).toBe("2026-11-01"); // 12:30 AM PDT
  });

  it("merges a late point into a finished day instead of replacing the archive", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-late-"));
    const day = "2026-12-24";
    const folder = join(dataDir, "points", HEX);
    mkdirSync(folder, { recursive: true });
    const lines = [];
    const start = Date.parse("2026-12-24T20:00:00.000Z");
    for (let i = 0; i < 721; i++) {
      lines.push(encodePoint({ t: start + i * 5000, lat: 39 + i * 0.0001, lon: -105, alt_baro: 10000 }));
    }
    writeFileSync(join(folder, day + ".pts.gz"), gzipSync(lines.join("\n") + "\n"));
    let now = Date.parse("2026-12-25T08:00:02.000Z");
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    const lateT = Date.parse("2026-12-25T07:59:58.000Z");
    recorder.recordAircraft({
      ok: true,
      stale: false,
      now,
      ac: [{ hex: HEX, lat: 40.5, lon: -105, alt_baro: 9000, seen_pos: 4 }],
    });
    expect(recorder.compressNextFinishedDay()).toBe(true);
    const history = recorder.readHistory(HEX);
    expect(history).toHaveLength(722);
    expect(history.some((p) => p.t === lateT && p.lat === 40.5)).toBe(true);
    expect(existsSync(join(folder, day + ".pts"))).toBe(false);
  });

  it("does not lose or double points if compression crashes at each step", () => {
    for (const step of ["wrote-temp", "verified", "renamed", "deleted-pts"]) {
      const dataDir = mkdtempSync(join(tmpdir(), "atv-crash-"));
      const day = "2026-12-24";
      const folder = join(dataDir, "points", HEX);
      mkdirSync(folder, { recursive: true });
      const lines = [
        encodePoint({ t: 1, lat: 39, lon: -105, alt_baro: 1000 }),
        encodePoint({ t: 2, lat: 39.1, lon: -105, alt_baro: 1000 }),
      ];
      writeFileSync(join(folder, day + ".pts"), lines.join("\n") + "\n");
      const now = Date.parse("2026-12-25T08:00:02.000Z");
      const crashing = createRecorder({
        dataDir,
        settings: settings(),
        nowMs: () => now,
        rosterHexes: [HEX],
        onCompressStep(name) {
          if (name === step) throw new Error("crash " + step);
        },
      });
      crashing.openStorage();
      expect(crashing.compressNextFinishedDay()).toBe(false);
      expect(crashing.health().error).toMatch(/crash/);
      const recovered = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
      recovered.openStorage();
      recovered.compressNextFinishedDay();
      const history = recovered.readHistory(HEX);
      expect(history.map((p) => p.t), step).toEqual([1, 2]);
    }
  });

  it("skips an older backup position and returns history in time order", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-order-"));
    let now = 1_000_000;
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.recordAircraft({ ok: true, stale: false, now, ac: [point(now, 39.0)] });
    now += 5000;
    recorder.recordAircraft({ ok: true, stale: false, now, ac: [point(now, 39.1)] });
    recorder.recordAircraft({ ok: true, stale: false, now: now - 30000, ac: [point(now - 30000, 38.5)] });
    const history = recorder.readHistory(HEX);
    expect(history.map((p) => p.lat)).toEqual([39.0, 39.1]);
    expect(history[0].t).toBeLessThan(history[1].t);
  });

  it("does not save the last position again when signal is lost", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-lost-"));
    const now = 2_000_000;
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.recordAircraft({ ok: true, stale: false, now, ac: [point(now, 39.3)] });
    recorder.recordAircraft({ ok: true, stale: false, now: now + 1000, ac: [] });
    expect(recorder.readHistory(HEX)).toHaveLength(1);
  });

  it("keeps every TFR area under one record and does not rewrite an unchanged TFR", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-tfr-"));
    const areas = [
      { type: "Feature", properties: { notam: "1/2345" }, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { type: "Feature", properties: { notam: "1/2345" }, geometry: { type: "Polygon", coordinates: [[[2, 2], [3, 2], [3, 3], [2, 2]]] } },
    ];
    const recorder = createRecorder({
      dataDir,
      settings: settings(),
      nowMs: () => 3_000_000,
      getTfrs: async () => ({ ok: true, stale: false, features: areas }),
    });
    recorder.openStorage();
    for (let i = 0; i < 10; i++) await recorder.refreshTfrs();
    const text = readFileSync(join(dataDir, "tfrs.jsonl"), "utf8").trim().split("\n");
    expect(text).toHaveLength(1);
    expect(JSON.parse(text[0]).data.areas).toHaveLength(2);
  });

  it("keeps one extra Pacific day so an old file is not deleted too soon", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-keep-"));
    const now = Date.parse("2026-12-25T04:00:00.000Z"); // evening Dec 24 Pacific
    const keepDay = pacificDay(now - 8 * 24 * 3600 * 1000);
    const dropDay = pacificDay(now - 10 * 24 * 3600 * 1000);
    mkdirSync(join(dataDir, "points", HEX), { recursive: true });
    writeFileSync(join(dataDir, "points", HEX, keepDay + ".pts"), encodePoint({ t: now - 8 * 86400000, lat: 1, lon: 2, alt_baro: 1 }) + "\n");
    writeFileSync(join(dataDir, "points", HEX, dropDay + ".pts"), encodePoint({ t: now - 10 * 86400000, lat: 1, lon: 2, alt_baro: 1 }) + "\n");
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.cleanup();
    expect(existsSync(join(dataDir, "points", HEX, keepDay + ".pts"))).toBe(true);
    expect(existsSync(join(dataDir, "points", HEX, dropDay + ".pts"))).toBe(false);
  });
});
