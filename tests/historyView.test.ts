import { describe, expect, it } from "vitest";
import {
  buildHistoryLegs,
  dayTotalMs,
  durationLabel,
  daySummary,
  emptyDayMessage,
  histItemLine,
  legLine,
  localDayKey,
  placeName,
  shouldReloadDay,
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
      B,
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
      B,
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
      B,
    );
    expect(legs[0].gap).toBe(true);
    expect(legLine(legs[0], B, limits, start, start)).toContain("signal lost");
  });

  it("says already airborne, airborne now, and near an airport", () => {
    const now = Date.now();
    const open = buildHistoryLegs([pt(now - 5 * 60000, 39.2, -104.9, 12000)], limits, B);
    expect(legLine(open[0], B, limits, now, now - 5 * 60000)).toContain("already airborne");
    expect(legLine(open[0], B, limits, now, now - 5 * 60000)).toContain("airborne now");
    const stale = buildHistoryLegs([pt(now - 20 * 60000, 39.2, -104.9, 12000)], limits, B);
    expect(legLine(stale[0], B, limits, now, now - 20 * 60000)).toContain("signal lost");
    expect(placeName({ t: now, lat: 38.0, lon: -105.5, alt_baro: "ground" }, B, limits)).toMatch(/^near |^[A-Z0-9]+$/);
  });

  it("uses the exact empty-day words", () => {
    expect(emptyDayMessage({ dayKey: "2026-12-28", firstRecorded: null, recordingStarted: null, pointsThatDay: 0 })).toBe("Not recorded yet");
    expect(emptyDayMessage({ dayKey: "2026-12-01", firstRecorded: Date.parse("2026-12-20T18:00:00Z"), recordingStarted: "2026-12-20", pointsThatDay: 0 })).toBe("Not recorded yet");
    expect(emptyDayMessage({ dayKey: "2026-12-28", firstRecorded: Date.parse("2026-12-20T18:00:00Z"), recordingStarted: "2026-12-20", pointsThatDay: 0 })).toBe("No signal that day");
    expect(emptyDayMessage({ dayKey: "2026-12-28", firstRecorded: Date.parse("2026-12-20T18:00:00Z"), recordingStarted: "2026-12-20", pointsThatDay: 4 })).toBe("No movement recorded");
  });

  it("names a day that has only possible moves", () => {
    expect(daySummary({ legs: 0, groundMoves: 0, possibleMoves: 2, minutes: 0 })).toBe("2 possible moves");
  });

  it("names the base on a reload", () => {
    expect(histItemLine({ kind: "leg", startClock: "9:30 AM", endClock: "9:50 AM", zoneShort: "MDT", from: "COS", to: "COS", minutes: 20, landingNotSeen: true, aboutEnd: true })).toBe("9:30 AM to about 9:50 AM MDT · COS to COS · 20 min · landing not seen");
    expect(histItemLine({ kind: "leg", startClock: "10:10 AM", endClock: "10:30 AM", zoneShort: "MDT", from: "COS", to: "COS", minutes: 20, takeoffNotSeen: true, aboutStart: true })).toBe("about 10:10 AM to 10:30 AM MDT · COS to COS · 20 min · takeoff not seen");
    expect(histItemLine({ kind: "unseen", from: "COS", to: "ABQ", startClock: "Wed, Dec 23 2:12 PM", endClock: "Sun, Dec 27 2:12 PM", zoneShort: "MST" })).toBe("Leg not seen · COS to ABQ · between Wed, Dec 23 2:12 PM and Sun, Dec 27 2:12 PM MST");
  });

  it("uses an old far ground point only when the takeoff is possible", () => {
    const start = Date.parse("2026-12-28T18:00:00Z");
    const far = buildHistoryLegs(
      [
        pt(start - 3 * 3600000, abq.la, abq.lo, "ground"),
        pt(start, cos.la, cos.lo, 9000),
        pt(start + 20 * 60000, cos.la + 0.2, cos.lo, 9000),
      ],
      limits,
      B,
    );
    expect(legLine(far[0], B, limits, start, start)).toContain("already airborne");
    expect(legLine(far[0], B, limits, start, start)).not.toContain("ABQ to");
    const near = buildHistoryLegs(
      [
        pt(start - 10 * 60000, cos.la, cos.lo, "ground"),
        pt(start, cos.la + 0.02, cos.lo, 4000),
      ],
      limits,
      B,
    );
    expect(legLine(near[0], B, limits, start, start)).toContain("COS to");
  });

  it("ends a leg after two slow minutes near a base and ignores a slow pass", () => {
    const start = Date.parse("2026-12-28T18:00:00Z");
    const parked = buildHistoryLegs(
      [
        { t: start, lat: cos.la, lon: cos.lo, alt_baro: 3000, gs: 120 },
        { t: start + 60000, lat: cos.la, lon: cos.lo, alt_baro: 500, gs: 20 },
        { t: start + 120000, lat: cos.la, lon: cos.lo, alt_baro: 400, gs: 10 },
        { t: start + 180000, lat: cos.la, lon: cos.lo, alt_baro: 400, gs: 5 },
      ],
      limits,
      B,
    );
    expect(parked).toHaveLength(1);
    expect(parked[0].landed).toBe(true);
    expect(parked[0].end.t).toBe(start + 60000);
    const pass = buildHistoryLegs(
      [
        { t: start, lat: cos.la + 0.4, lon: cos.lo, alt_baro: 4000, gs: 140 },
        { t: start + 30000, lat: cos.la, lon: cos.lo, alt_baro: 800, gs: 25 },
        { t: start + 60000, lat: cos.la - 0.4, lon: cos.lo, alt_baro: 4000, gs: 140 },
      ],
      limits,
      B,
    );
    expect(pass).toHaveLength(1);
    expect(pass[0].open).toBe(true);
    expect(pass[0].landed).toBeUndefined();
  });

  it("adds the leg times that are shown and reloads today when opened", () => {
    const legs = [
      { start: { t: 0, lat: 0, lon: 0 }, end: { t: 40 * 60000 + 20000, lat: 0, lon: 0 }, origin: null, pts: [], last: { t: 0, lat: 0, lon: 0 } },
      { start: { t: 0, lat: 0, lon: 0 }, end: { t: 3 * 60000 + 20000, lat: 0, lon: 0 }, origin: null, pts: [], last: { t: 0, lat: 0, lon: 0 } },
    ];
    expect(durationLabel(40 * 60000 + 20000)).toBe("40 min");
    expect(durationLabel(3 * 60000 + 20000)).toBe("3 min");
    expect(durationLabel(dayTotalMs(legs))).toBe("43 min");
    expect(shouldReloadDay("2026-12-28", "2026-12-28", true)).toBe(true);
    expect(shouldReloadDay("2026-12-27", "2026-12-28", true)).toBe(false);
  });
});
