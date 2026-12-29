import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { savedElevations, worldPixel } from "./terrain.mjs";
import { groundFlags } from "./legs.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyLastPoint, lastSeenRows, newerPoint } from "./last-seen.mjs";
import { createRecorder, encodePoint, loadRecorderSettings, pacificDay } from "./recorder.mjs";
import bases from "../src/data/bases.json" with { type: "json" };

const settings = { parkNearNm: 1.6, unseenLandNearNm: 5, unseenLandAboveFt: 2500 };
const now = Date.parse("2026-12-28T20:00:00Z");
const cos = bases.find((base) => base.c === "COS");

function point(partial) {
  return { t: now - 3600000, lat: cos.la, lon: cos.lo, alt_baro: "ground", ...partial };
}

describe("last seen classification", () => {
  it("uses the newer observed point", () => {
    const saved = point({ t: now - 5000, lat: 38.8 });
    const observed = point({ t: now - 1000, lat: 38.81 });
    expect(newerPoint(saved, observed)).toBe(observed);
    expect(newerPoint(observed, saved)).toBe(observed);
  });

  it("marks a ground point at a base as parked there", () => {
    const row = classifyLastPoint(point({}), bases, settings, now);
    expect(row.status).toBe("parked");
    expect(row.code).toBe("COS");
    expect(row.base).toBe(true);
  });

  it("marks T-85 on the ground at HMT", () => {
    const row = classifyLastPoint(point({ lat: 33.734, lon: -117.023 }), bases, settings, now);
    expect(row.status).toBe("parked");
    expect(row.code).toBe("HMT");
    expect(row.base).toBe(false);
  });

  it("marks a low last airborne point near a base as likely landed", () => {
    const row = classifyLastPoint(point({ alt_baro: cos.el + 800, lat: cos.la + 0.02 }), bases, settings, now);
    expect(row.status).toBe("likely landed");
    expect(row.code).toBe("COS");
    expect(row.base).toBe(true);
  });

  it("keeps a 12,000 ft loss out of every base", () => {
    const row = classifyLastPoint(point({ alt_baro: 12000 }), bases, settings, now);
    expect(row.status).toBe("lost in the air");
    expect(row.base).toBe(false);
  });

  it("keeps a 29 day point and marks a 31 day point not seen in 30 days", () => {
    const recent = classifyLastPoint(point({ t: now - 29 * 86400000 }), bases, settings, now);
    const old = classifyLastPoint(point({ t: now - 31 * 86400000 }), bases, settings, now);
    expect(recent.status).toBe("parked");
    expect(old.status).toBe("not seen in 30 days");
    expect(old.place).toBe("parked");
    expect(old.code).toBe("COS");
    expect(old.lat).toBe(cos.la);
    expect(old.t).toBe(now - 31 * 86400000);
  });

  it("lists every roster aircraft and drops one that was removed", () => {
    const points = new Map([["a54127", point({ lat: 33.734, lon: -117.023 })]]);
    const rows = lastSeenRows(
      [
        { id: "T-85", h: "a54127" },
        { id: "T-10", h: "a5c9b5" },
      ],
      bases,
      points,
      settings,
      now,
    );
    expect(rows.map((row) => row.id)).toEqual(["T-85", "T-10"]);
    expect(rows[0].code).toBe("HMT");
    expect(rows[1].status).toBe("never recorded");
    const kept = lastSeenRows([{ id: "T-10", h: "a5c9b5" }], bases, points, settings, now);
    expect(kept.map((row) => row.id)).toEqual(["T-10"]);
  });

  it("picks up a base added after the aircraft parked", () => {
    const parked = point({ lat: 39.1, lon: -105.2 });
    const before = classifyLastPoint(parked, bases, settings, now);
    expect(before.base).toBe(false);
    const added = [...bases, { c: "ZZZ", n: "New Field", la: 39.1, lo: -105.2, el: 6000, g: "RMCC" }];
    const after = classifyLastPoint(parked, added, settings, now);
    expect(after.status).toBe("parked");
    expect(after.code).toBe("ZZZ");
    expect(after.base).toBe(true);
  });

  it("uses the newer observed point after a landing and shutdown", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-land-"));
    let clock = now;
    const recorder = createRecorder({
      dataDir,
      settings: { ...settings, repeatWindowMs: 2000, groundMoveFt: 25, parkedEveryMs: 300000, feetPerNm: 6076.12, retainDays: 7 },
      nowMs: () => clock,
      rosterHexes: ["a5c9b5"],
    });
    recorder.openStorage();
    recorder.recordAircraft({ ok: true, stale: false, now: clock, ac: [{ hex: "a5c9b5", lat: 38.9, lon: -104.7, alt_baro: 4000, gs: 140, seen_pos: 0 }] });
    clock += 5000;
    recorder.recordAircraft({ ok: true, stale: false, now: clock, ac: [{ hex: "a5c9b5", lat: cos.la, lon: cos.lo, alt_baro: "ground", gs: 0, seen_pos: 0 }] });
    clock += 2000;
    recorder.recordAircraft({ ok: true, stale: false, now: clock, ac: [] });
    const point = recorder.lastPoints().get("a5c9b5");
    const row = classifyLastPoint(point, bases, settings, clock);
    expect(row.status).toBe("parked");
    expect(row.code).toBe("COS");
    expect(row.base).toBe(true);
  });
});

const rules = loadRecorderSettings();
const rdm = bases.find((base) => base.c === "RDM");
const HMT = { la: 33.734, lo: -117.023 };

function sit(recorder, clock, field, alt, minutes) {
  for (let m = 0; m <= minutes; m++) {
    clock.t = now + m * 60000;
    recorder.recordAircraft({ ok: true, stale: false, now: clock.t, ac: [{ hex: "a54127", lat: field.la, lon: field.lo, alt_baro: alt, gs: 0, seen_pos: 0 }] });
  }
}

function seenBy(recorder, at) {
  return classifyLastPoint(recorder.lastPoints().get("a54127"), bases, rules, at, { run: recorder.slowRuns().get("a54127") });
}

describe("slow aircraft that never report ground", () => {
  for (const [code, field, alt, isBase] of [["HMT", HMT, 1510, false], ["RDM", rdm, 3078, true]]) {
    it(`is parked at ${code} after sitting 10 minutes at gs 0 and ${alt} ft, also after a restart`, () => {
      const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-slow-"));
      const clock = { t: now };
      const make = () => {
        const recorder = createRecorder({ dataDir, settings: rules, nowMs: () => clock.t, rosterHexes: ["a54127"] });
        recorder.openStorage();
        return recorder;
      };
      const recorder = make();
      sit(recorder, clock, field, alt, 1);
      expect(seenBy(recorder, clock.t).status).not.toBe("parked");
      sit(recorder, clock, field, alt, 10);
      const history = recorder.readHistory("a54127");
      expect(groundFlags(history, rules).at(-1)).toBe(true);
      expect(seenBy(recorder, clock.t)).toMatchObject({ status: "parked", code, base: isBase });
      expect(seenBy(make(), clock.t)).toMatchObject({ status: "parked", code, base: isBase });
      recorder.stop();
      expect(seenBy(make(), clock.t)).toMatchObject({ status: "parked", code, base: isBase });
    });
  }

  it("reads the stretch from point files written before this rule", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-files-"));
    mkdirSync(join(dataDir, "points", "a54127"), { recursive: true });
    const lines = [0, 5, 10].map((m) => encodePoint({ hex: "a54127", t: now + m * 60000, lat: HMT.la, lon: HMT.lo, alt_baro: 1510, gs: 0 }));
    writeFileSync(join(dataDir, "points", "a54127", pacificDay(now) + ".pts"), lines.join("\n") + "\n");
    const recorder = createRecorder({ dataDir, settings: rules, nowMs: () => now + 3600000, rosterHexes: ["a54127"] });
    recorder.openStorage();
    expect(seenBy(recorder, now + 3600000)).toMatchObject({ status: "parked", code: "HMT" });
  });
});

function saveTile(dataDir, lat, lon, feet) {
  const png = new PNG({ width: 256, height: 256 });
  const encoded = Math.round(feet / 3.280839895) + 32768;
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = Math.floor(encoded / 256);
    png.data[i + 1] = encoded % 256;
    png.data[i + 3] = 255;
  }
  const pixel = worldPixel(lat, lon);
  const dir = join(dataDir, "terrain", "12", String(Math.floor(pixel.x / 256)));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, Math.floor(pixel.y / 256) + ".png"), PNG.sync.write(png));
}

describe("likely landed at an airport", () => {
  // 0.01 degrees of latitude is 0.6 NM.
  const approach = point({ lat: HMT.la + 0.01, lon: HMT.lo, alt_baro: 2300, gs: 110 });

  it("uses the saved terrain height for HMT", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-tile-"));
    saveTile(dataDir, HMT.la, HMT.lo, 1512);
    const row = classifyLastPoint(approach, bases, rules, now, { elevationAt: savedElevations(dataDir) });
    expect(row).toMatchObject({ status: "likely landed", code: "HMT", base: false });
  });

  it("reads heights past the time cap in the background", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-cap-"));
    saveTile(dataDir, HMT.la, HMT.lo, 1512);
    const elevationAt = savedElevations(dataDir, 0);
    expect(elevationAt(HMT.la, HMT.lo)).toBe(null);
    await new Promise((resolve) => setImmediate(resolve));
    expect(elevationAt(HMT.la, HMT.lo)).toBeCloseTo(1512, -1);
  });

  it("stays lost in the air near HMT with no tile or a broken one", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "atv-seen-notile-"));
    expect(classifyLastPoint(approach, bases, rules, now, { elevationAt: savedElevations(dataDir) })).toMatchObject({ status: "lost in the air", code: "HMT" });
    const pixel = worldPixel(HMT.la, HMT.lo);
    const dir = join(dataDir, "terrain", "12", String(Math.floor(pixel.x / 256)));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, Math.floor(pixel.y / 256) + ".png"), "broken");
    expect(classifyLastPoint(approach, bases, rules, now, { elevationAt: savedElevations(dataDir) })).toMatchObject({ status: "lost in the air", code: "HMT" });
  });
});
