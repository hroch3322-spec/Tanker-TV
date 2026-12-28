import { describe, expect, it } from "vitest";
import { ellipsoidAltitudeFt, fillAltitudes, heightAboveGround, round50, segmentStyle, trackColor } from "./heights.mjs";

describe("leg heights", () => {
  it("corrects the three Hemet samples to altitude above sea level", () => {
    const rows = [
      [33.730453, -117.029842, 1300, 1425, 1532],
      [33.735103, -117.019043, 1200, 1425, 1532],
      [33.733795, -117.021995, 1300, 1400, 1507],
    ];
    for (const [lat, lon, alt_baro, alt_geom, want] of rows) {
      const got = ellipsoidAltitudeFt({ lat, lon, alt_baro, alt_geom });
      expect(Math.abs(got - want)).toBeLessThanOrEqual(5);
    }
  });

  it("fills a missing alt_geom from a neighbor within 5 minutes", () => {
    const t = Date.parse("2026-12-28T18:00:00Z");
    const near = fillAltitudes([
      { t, lat: 33.73, lon: -117.02, alt_baro: 2000, alt_geom: 2100 },
      { t: t + 60000, lat: 33.73, lon: -117.02, alt_baro: 2100 },
    ]);
    expect(near[1]).toBeGreaterThan(near[0]);
    const far = fillAltitudes([
      { t, lat: 33.73, lon: -117.02, alt_baro: 2000, alt_geom: 2100 },
      { t: t + 6 * 60000, lat: 33.73, lon: -117.02, alt_baro: 2100 },
    ]);
    expect(far[1]).toBeNull();
  });

  it("colors height edges and treats low heights as unknown or zero", () => {
    expect(trackColor({ ground: false, heightFt: round50(450) })).toBe("#E6007A");
    expect(trackColor({ ground: false, heightFt: round50(500) })).toBe("#E69F00");
    expect(trackColor({ ground: false, heightFt: round50(1500) })).toBe("#E69F00");
    expect(trackColor({ ground: false, heightFt: round50(1550) })).toBe("#0072B2");
    expect(heightAboveGround(1400, 1500, false)).toBe(0);
    expect(heightAboveGround(1300, 1500, false)).toBeNull();
    expect(round50(450)).toBe(450);
  });

  it("dashes a gap over 30 seconds and not a 30 second gap", () => {
    const a = { t: 0, ground: false, heightFt: 800 };
    expect(segmentStyle(a, { t: 30000, ground: false, heightFt: 800 }).dashed).toBe(false);
    expect(segmentStyle(a, { t: 31000, ground: false, heightFt: 800 }).dashed).toBe(true);
  });
});
