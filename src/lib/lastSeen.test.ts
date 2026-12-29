import { describe, expect, it } from "vitest";
import { lastSeenLabel, lastSeenStamp, type LastSeenRow } from "./lastSeen";

const row = (partial: Partial<LastSeenRow>): LastSeenRow => ({
  id: "T-85",
  hex: "a54127",
  t: Date.parse("2026-12-28T00:31:00Z"),
  lat: 33.039167,
  lon: -116.915167,
  alt: "ground",
  status: "parked",
  place: "parked",
  code: "RNM",
  base: true,
  zone: "America/Los_Angeles",
  ...partial,
});

describe("last seen labels", () => {
  it("prints the place date and zone, never now", () => {
    const stamp = lastSeenStamp(Date.parse("2026-12-28T00:31:00Z"), "America/Los_Angeles");
    expect(stamp).toBe("Dec 27, 4:31 PM PST");
    expect(stamp).not.toMatch(/now/i);
    expect(lastSeenLabel(row({}), "Ramona")).toBe("Parked at Ramona (RNM), last seen Dec 27, 4:31 PM PST");
  });

  it("names an airport park and a lost-in-air point", () => {
    expect(lastSeenLabel(row({ code: "HMT", base: false, lat: 33.734, lon: -117.023 }))).toContain("Parked at HMT");
    expect(lastSeenLabel(row({ status: "likely landed", place: "likely landed" }), "Ramona")).toContain("landing not seen");
    expect(lastSeenLabel(row({ status: "lost in the air", place: "lost in the air", base: false, alt: 12000 }))).toContain("Last seen in the air near RNM");
  });
});
