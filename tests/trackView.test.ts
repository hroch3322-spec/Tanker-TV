import { describe, expect, it } from "vitest";
import { createTrackSession, segmentStyle } from "../src/lib/trackView";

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

  it("shows only the second of two quick taps", () => {
    const session = createTrackSession();
    const first = session.begin("leg-1");
    const second = session.begin("leg-2");
    expect(session.accept(first)).toBe(false);
    expect(session.accept(second)).toBe(true);
    expect(session.picked()).toBe("leg-2");
  });
});
