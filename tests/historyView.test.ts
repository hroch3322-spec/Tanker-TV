import { describe, expect, it } from "vitest";
import {
  buildHistoryLegs,
  emptyDayMessage,
  legLine,
  localDayKey,
  placeName,
  type HistoryLimits,
} from "../src/lib/historyView";
import bases from "../src/data/bases.json";

const limits: HistoryLimits = { baseNearNm: 3, airportNearNm: 3, airborneNowMs: 600000, legGapMs: 45 * 60 * 1000 };
const B = bases as { c: string; n: string; la: number; lo: number }[];
const cos = B.find((b) => b.c === "COS")!;
const abq = B.find((b) => b.c === "ABQ")!;

function pt(t: number, lat: number, lon: number, alt: unknown) {
  return { t, lat, lon, alt_baro: alt, gs: 180 };
}

describe("history screen legs", () => {
  it("keeps a two-minute leg and names the start base", () => {
    const start = Date.parse("2026-12-28T16:30:00Z");
    const legs = buildHistoryLegs(
      [
        pt(start - 60000, cos.la, cos.lo, "ground"),
        pt(start, cos.la, cos.lo, 8000),
        pt(start + 120000, abq.la, abq.lo, 9000),
        pt(start + 180000, abq.la, abq.lo, "ground"),
      ],
      limits,
    );
    expect(legs).toHaveLength(1);
    expect(legs[0].end.t - legs[0].start.t).toBe(180000);
    const line = legLine(legs[0], B, limits, start + 180000, start + 180000);
    expect(line).toContain("COS");
    expect(line).toContain("ABQ");
    expect(line).toMatch(/MST|MDT/);
  });

  it("keeps a leg that crosses midnight on the day it started", () => {
    const start = Date.parse("2026-12-28T06:30:00Z"); // 11:30 PM MST
    const legs = buildHistoryLegs(
      [
        pt(start - 60000, cos.la, cos.lo, "ground"),
        pt(start, cos.la, cos.lo, 7000),
        pt(start + 30 * 60000, cos.la + 0.5, cos.lo - 0.4, 8000),
        pt(start + 60 * 60000, abq.la + 0.4, abq.lo + 0.4, 8000),
        pt(start + 90 * 60000, abq.la, abq.lo, 8000),
        pt(start + 2 * 3600000 + 60000, abq.la, abq.lo, "ground"),
      ],
      limits,
    );
    expect(legs).toHaveLength(1);
    expect(localDayKey(legs[0].start.t, "America/Denver")).toBe("2026-12-27");
  });

  it("marks a signal gap and does not call it a landing", () => {
    const start = Date.parse("2026-12-28T16:00:00Z");
    const legs = buildHistoryLegs(
      [
        pt(start, cos.la, cos.lo, 8000),
        pt(start + 10 * 60000, cos.la + 0.4, cos.lo, 9000),
        pt(start + 70 * 60000, abq.la, abq.lo, 9000),
        pt(start + 80 * 60000, abq.la, abq.lo, "ground"),
      ],
      limits,
    );
    expect(legs[0].gap).toBe(true);
    expect(legLine(legs[0], B, limits, start, start)).toContain("signal lost");
  });

  it("says already airborne, airborne now, and near an airport", () => {
    const now = Date.now();
    const open = buildHistoryLegs([pt(now - 5 * 60000, 39.2, -104.9, 12000)], limits);
    expect(legLine(open[0], B, limits, now, now - 5 * 60000)).toContain("already airborne");
    expect(legLine(open[0], B, limits, now, now - 5 * 60000)).toContain("airborne now");
    const stale = buildHistoryLegs([pt(now - 20 * 60000, 39.2, -104.9, 12000)], limits);
    expect(legLine(stale[0], B, limits, now, now - 20 * 60000)).toContain("signal lost");
    expect(placeName({ t: now, lat: 38.0, lon: -105.5, alt_baro: "ground" }, B, limits)).toMatch(/^near |^[A-Z0-9]+$/);
  });

  it("uses the exact empty-day words", () => {
    expect(emptyDayMessage({ dayKey: "2026-12-28", firstRecorded: null, recordingStarted: null, pointsThatDay: 0 })).toBe("Not recorded yet");
    expect(emptyDayMessage({ dayKey: "2026-12-01", firstRecorded: Date.parse("2026-12-20T18:00:00Z"), recordingStarted: "2026-12-20", pointsThatDay: 0 })).toBe("Not recorded yet");
    expect(emptyDayMessage({ dayKey: "2026-12-28", firstRecorded: Date.parse("2026-12-20T18:00:00Z"), recordingStarted: "2026-12-20", pointsThatDay: 0 })).toBe("No signal that day");
    expect(emptyDayMessage({ dayKey: "2026-12-28", firstRecorded: Date.parse("2026-12-20T18:00:00Z"), recordingStarted: "2026-12-20", pointsThatDay: 4 })).toBe("No legs recorded");
  });
});
