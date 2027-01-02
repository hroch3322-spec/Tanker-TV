import { describe, expect, it } from "vitest";
import { chartFeet, chartHeightLabels, chartLines, chartViewBox, createTrackSession, feetLabel, joinTrackLines, markerFacts, segmentStyle, shouldRefreshLeg, takeoffIndex } from "../src/lib/trackView";

const air = { t: 0, lat: 1, lon: 1, ground: false, gs: 120, altFt: 2000, heightFt: 800, groundFt: 1200 };

describe("track view", () => {
  it("dashes only gaps over 30 seconds", () => {
    expect(segmentStyle(air, { ...air, t: 30000 }).dashed).toBe(false);
    expect(segmentStyle(air, { ...air, t: 31000 }).dashed).toBe(true);
  });

  it("keeps the track, marker, and zoom state across a refresh", () => {
    const session = createTrackSession();
    const id = session.begin("leg-1");
    session.markZoomed();
    session.setMarker(4);
    const kept = session.refreshKeeps();
    expect(session.accept(id)).toBe(true);
    expect(kept).toEqual({ picked: "leg-1", marker: 4, zoomed: true });
    expect(session.shouldZoom()).toBe(false);
  });

  it("joins neighboring pieces that share a style", () => {
    const lines = joinTrackLines([
      { ...air, t: 0 },
      { ...air, t: 10000 },
      { ...air, t: 20000 },
      { ...air, t: 60000 },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0].points).toHaveLength(3);
    expect(lines[1].style.dashed).toBe(true);
  });

  it("a refresh keeps zoom and the marker time", () => {
    const session = createTrackSession();
    session.begin("leg-1");
    session.markZoomed();
    session.setMarker(3);
    session.refresh();
    expect(session.shouldZoom()).toBe(false);
    expect(session.refreshKeeps().marker).toBe(3);
  });

  it("keeps 0 and the top chart numbers and skips overlaps", () => {
    const y = (mark: number) => 140 - mark / 50;
    const labels = chartHeightLabels([0, 500, 1500, 1600], y);
    expect(labels).toContain(0);
    expect(labels).toContain(1600);
    expect(feetLabel(6750)).toBe("6,750");
  });

  it("drops the other number when it sits on the top chart number", () => {
    const y = (mark: number) => 110 - (mark / 1600) * 96;
    const labels = chartHeightLabels([0, 500, 1500, 1600], y);
    expect(labels).toContain(1600);
    expect(labels).not.toContain(1500);
    expect(labels).toContain(0);
  });

  it("starts a leg at takeoff and keeps all four marker facts", () => {
    const taxi = { ...air, t: 1, ground: true, heightFt: null, altFt: null, gs: 12 };
    expect(takeoffIndex([taxi, { ...air, t: 2 }])).toBe(1);
    expect(takeoffIndex([taxi])).toBe(0);
    expect(markerFacts(taxi, "1:28:00 PM", "MST")).toEqual({
      time: "1:28:00 PM MST",
      above: "On the ground",
      altitude: "unknown",
      speed: "12 kt",
    });
    expect(markerFacts({ ...air, heightFt: null, altFt: null, gs: null }, "1:30:00 PM", "MST")).toEqual({
      time: "1:30:00 PM MST",
      above: "unknown",
      altitude: "unknown",
      speed: "unknown",
    });
    expect(markerFacts(air, "1:31:00 PM", "MST").above).toBe("about 800 ft AGL");
    expect(markerFacts(air, "1:31:00 PM", "MST").altitude).toBe("2,000 ft MSL");
  });

  it("refreshes only an open leg seen in the last 10 minutes", () => {
    const now = Date.parse("2026-12-28T20:00:00Z");
    expect(shouldRefreshLeg(true, now - 60000, now)).toBe(true);
    expect(shouldRefreshLeg(false, now - 60000, now)).toBe(false);
    expect(shouldRefreshLeg(true, now - 11 * 60000, now)).toBe(false);
  });

  it("uses the chart box size for the viewBox", () => {
    expect(chartViewBox(412, 88)).toBe("0 0 412 88");
    expect(chartViewBox(412.4, 131.6)).toBe("0 0 412 132");
  });

  it("draws a practice landing as one connected leg, with ground on 0 ft", () => {
    const ground = { ...air, ground: true, heightFt: null, altFt: null, gs: 0 };
    const points = [
      { ...ground, t: 0 },
      { ...air, t: 20000, heightFt: 400 },
      { ...air, t: 40000, heightFt: 1200 },
      { ...air, t: 60000, heightFt: 300 },
      { ...ground, t: 80000 },
      { ...ground, t: 100000 },
      { ...air, t: 120000, heightFt: 500 },
      { ...air, t: 140000, heightFt: 1400 },
    ];
    const lines = chartLines(points);
    expect(lines.length).toBeGreaterThan(1);
    for (let i = 1; i < lines.length; i++) {
      const prev = lines[i - 1].points[lines[i - 1].points.length - 1];
      const next = lines[i].points[0];
      expect(next).toEqual(prev);
    }
    const groundLine = lines.find((line) => line.style.color === "#000000" && line.points.some((point, index) => point.feet === 0 && line.points[index + 1]?.feet === 0));
    expect(groundLine).toBeTruthy();
    expect(lines.some((line) => line.style.color === "#000000" && line.points.some((point) => point.feet === 0) && line.points.some((point) => point.feet > 0))).toBe(true);
    expect(chartFeet(points[0])).toBe(0);
    expect(chartFeet({ ...air, heightFt: null })).toBe(null);
  });

  it("draws a Not seen gap as a dashed gray line joined to the lines beside it", () => {
    const points = [
      { ...air, t: 0, heightFt: 800 },
      { ...air, t: 20000, heightFt: 900 },
      { ...air, t: 70000, heightFt: 700 },
      { ...air, t: 90000, heightFt: 600 },
    ];
    const lines = chartLines(points);
    expect(lines).toHaveLength(3);
    expect(lines[1].style).toEqual({ color: "#888888", dashed: true, weight: 2 });
    expect(lines[1].points[0]).toEqual(lines[0].points[lines[0].points.length - 1]);
    expect(lines[2].points[0]).toEqual(lines[1].points[lines[1].points.length - 1]);
    expect(chartLines([{ ...air, t: 0 }, { ...air, t: 10000, heightFt: null }, { ...air, t: 20000 }]).every((line) => line.points.every((point) => point.feet !== null))).toBe(true);
    expect(chartLines([{ ...air, t: 0 }, { ...air, t: 10000, heightFt: null }, { ...air, t: 20000 }])).toHaveLength(0);
  });

  it("shows only the second of two quick taps", () => {
    const session = createTrackSession();
    const first = session.begin("leg-1");
    const second = session.begin("leg-2");
    expect(session.accept(first)).toBe(false);
    expect(session.accept(second)).toBe(true);
    expect(session.picked()).toBe("leg-2");
  });
});
