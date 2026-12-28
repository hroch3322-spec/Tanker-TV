import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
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
    expect(again.activeAt("fires", past).active.some((row) => row.n === "fire-60")).toBe(true);
    expect(again.activeAt("tfrs", past).active.some((row) => row.n === "tfr-60")).toBe(true);
    expect(again.activeAt("perimeters", past).active.some((row) => row.n === "peri-60")).toBe(true);
    expect(readdirSync(join(dataDir, "archives", "fires")).some((name) => name.endsWith(".jsonl.gz"))).toBe(true);
  });

  it("loses nothing and doubles nothing if archive saving stops partway", () => {
    const steps = ["read", "write", "verified", "snapshot", "archived", "live-rewritten"];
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
      const rows = recovered.activeAt("fires", past).active.filter((row) => row.n === "fire-60");
      expect(rows, stopAt).toHaveLength(1);
    }
  });

  it("renames a damaged archive and keeps recording", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-bad-"));
    const now = Date.parse("2026-12-28T20:00:00Z");
    const past = now - 60 * 86400000;
    const day = pacificDay(past);
    mkdirSync(join(dataDir, "archives", "fires"), { recursive: true });
    const archive = join(dataDir, "archives", "fires", day + ".jsonl.gz");
    writeFileSync(archive, "not-gzip");
    writeFileSync(join(dataDir, "fires.jsonl"), JSON.stringify({ t: past, id: "fire-new", op: "upsert", data: { n: "fire-new" }, hash: "h" }) + "\n");
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.cleanup();
    expect(existsSync(archive + ".bad")).toBe(true);
    expect(recorder.health().badArchives.some((name) => name.endsWith(".bad"))).toBe(true);
    expect(existsSync(archive)).toBe(true);
    expect(readFileSync(archive).equals(readFileSync(archive + ".bad"))).toBe(false);
    recorder.recordAircraft({
      ok: true,
      stale: false,
      now,
      ac: [{ hex: HEX, lat: 39.1, lon: -105, alt_baro: 8000, seen_pos: 0 }],
    });
    expect(recorder.readHistory(HEX).some((p) => p.lat === 39.1)).toBe(true);
    expect(recorder.health().writable).toBe(true);
  });

  it("keeps cleanup and activeAt under 300 MB and half a second", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-mem-"));
    const now = Date.parse("2026-12-28T20:00:00Z");
    const ring = (n) => Array.from({ length: 200 }, (_, i) => [-105 + (i % 20) * 0.001, 39 + Math.floor(i / 20) * 0.001]);
    mkdirSync(join(dataDir, "archives", "perimeters"), { recursive: true });
    const active = [];
    for (let i = 0; i < 300; i++) {
      active.push({ t: now - 70 * 86400000, id: "p" + i, op: "upsert", data: { n: "p" + i, geometry: ring(i) }, hash: "h" + i });
    }
    for (let age = 60; age >= 9; age--) {
      const dayMs = now - age * 86400000;
      const day = pacificDay(dayMs);
      const events = [];
      for (let i = 0; i < 100; i++) {
        const id = "p" + (i % 300);
        const ev = { t: dayMs + i * 1000, id, op: "upsert", data: { n: id, geometry: ring(i) }, hash: day + "-" + i };
        events.push(ev);
        active[i % 300] = ev;
      }
      const text = events.map((ev) => JSON.stringify(ev)).join("\n") + "\n";
      writeFileSync(join(dataDir, "archives", "perimeters", day + ".jsonl.gz"), gzipSync(text));
      writeFileSync(join(dataDir, "archives", "perimeters", day + ".snap.gz"), gzipSync(JSON.stringify(active)));
    }
    const live = [];
    for (let i = 0; i < 20; i++) {
      live.push(JSON.stringify({ t: now - i * 1000, id: "live" + i, op: "upsert", data: { n: "live" + i, geometry: ring(i) }, hash: "l" + i }));
    }
    writeFileSync(join(dataDir, "perimeters.jsonl"), live.join("\n") + "\n");
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    const before = process.memoryUsage().rss;
    const t0 = Date.now();
    recorder.cleanup();
    const cleanupMs = Date.now() - t0;
    const t1 = Date.now();
    const answer = recorder.activeAt("perimeters", now - 30 * 86400000);
    const rows = answer.active;
    const activeMs = Date.now() - t1;
    const rssMb = process.memoryUsage().rss / 1024 / 1024;
    const heapMb = process.memoryUsage().heapUsed / 1024 / 1024;
    console.log(JSON.stringify({ cleanupMs, activeMs, rssMb: Math.round(rssMb), heapMb: Math.round(heapMb), beforeMb: Math.round(before / 1024 / 1024), active: rows.length }));
    expect(cleanupMs).toBeLessThan(500);
    expect(activeMs).toBeLessThan(500);
    expect(rssMb).toBeLessThan(300);
    expect(rows.length).toBeGreaterThan(0);
    const day = pacificDay(now - 30 * 86400000);
    const archive = join(dataDir, "archives", "perimeters", day + ".jsonl.gz");
    const mtime = statSync(archive).mtimeMs;
    recorder.cleanup();
    expect(statSync(archive).mtimeMs).toBe(mtime);
  });

  it("marks activeAt incomplete when a day archive had to be skipped", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-incomplete-"));
    const now = Date.parse("2026-12-28T20:00:00Z");
    const past = now - 20 * 86400000;
    const day = pacificDay(past);
    mkdirSync(join(dataDir, "archives", "fires"), { recursive: true });
    writeFileSync(join(dataDir, "archives", "fires", day + ".jsonl.gz"), "damaged");
    writeFileSync(join(dataDir, "fires.jsonl"), "");
    const recorder = createRecorder({ dataDir, settings: settings(), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    const answer = recorder.activeAt("fires", past);
    expect(answer.incomplete).toBe(true);
  });

  it("does not open archives on a later cleanup when nothing new is old enough", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-year-quiet-"));
    let now = Date.parse("2026-12-28T20:00:00Z");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      join(dataDir, "fires.jsonl"),
      JSON.stringify({ t: now - 20 * 86400000, id: "fire-old", op: "upsert", data: { n: "fire-old" }, hash: "h" }) + "\n",
    );
    const recorder = createRecorder({ dataDir, settings: settings({ cleanupEveryMs: 1 }), nowMs: () => now, rosterHexes: [HEX] });
    recorder.openStorage();
    recorder.cleanup();
    expect(readdirSync(join(dataDir, "archives", "fires")).some((name) => name.endsWith(".snap.gz"))).toBe(true);
    const opened = recorder.archiveOpens();
    now += 3600000;
    recorder.cleanup();
    expect(recorder.archiveOpens()).toBe(opened);
    expect(recorder.activeAt("fires", now).active.some((row) => row.n === "fire-old")).toBe(true);
  });

  it("keeps activeAt right across crashes, a missing snapshot, and a damaged snapshot", () => {
    const start = Date.parse("2026-11-01T18:00:00Z");
    const dayMs = (d) => start + d * 86400000;
    const expected = (d) => {
      const names = [];
      for (let i = 0; i < 30; i++) {
        if (i <= d && i + 15 > d) names.push("fire-" + i);
      }
      return names.sort();
    };
    const checkAll = (recorder) => {
      for (let d = 0; d < 30; d++) {
        const got = recorder.activeAt("fires", dayMs(d) + 10).active.map((row) => row.n).sort();
        expect(got, "day " + d).toEqual(expected(d));
      }
    };
    const run = (crashStep, damageDay) => {
      const dataDir = mkdtempSync(join(tmpdir(), "atv-year-days-"));
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(join(dataDir, "fires.jsonl"), "");
      let now = dayMs(0);
      let crashed = false;
      const make = () =>
        createRecorder({
          dataDir,
          settings: settings({ cleanupEveryMs: 1, eventLiveDays: 8 }),
          nowMs: () => now,
          rosterHexes: [HEX],
          onArchiveStep(step) {
            if (crashStep && !crashed && step === crashStep && pacificDay(now) === pacificDay(dayMs(20))) {
              crashed = true;
              throw new Error("stop " + step);
            }
          },
        });
      let recorder = make();
      recorder.openStorage();
      for (let d = 0; d <= 40; d++) {
        now = dayMs(d);
        let extra = "";
        if (d < 30) extra += JSON.stringify({ t: now, id: "fire-" + d, op: "upsert", data: { n: "fire-" + d }, hash: "u" + d }) + "\n";
        if (d >= 15 && d - 15 < 30) extra += JSON.stringify({ t: now + 1, id: "fire-" + (d - 15), op: "remove", data: { n: "fire-" + (d - 15) }, hash: "r" + d }) + "\n";
        if (extra) writeFileSync(join(dataDir, "fires.jsonl"), readFileSync(join(dataDir, "fires.jsonl"), "utf8") + extra);
        try {
          recorder.cleanup();
        } catch {
          recorder = make();
          recorder.openStorage();
          recorder.cleanup();
        }
        if (damageDay === d) {
          const dir = join(dataDir, "archives", "fires");
          const snaps = readdirSync(dir).filter((name) => name.endsWith(".snap.gz")).sort();
          writeFileSync(join(dir, snaps[snaps.length - 1]), "damaged-snapshot");
        }
      }
      checkAll(recorder);
    };
    for (const step of ["read", "write", "verified", "snapshot", "archived", "live-rewritten"]) run(step, null);
    run(null, 22);
  }, 30000);
});
