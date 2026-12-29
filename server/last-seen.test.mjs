import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyLastPoint, lastSeenRows, newerPoint } from "./last-seen.mjs";
import { createRecorder } from "./recorder.mjs";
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
