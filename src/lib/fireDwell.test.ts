import { describe, expect, it } from "vitest";
import { dwellMinutesForSamples, positionAgeWithSnapshot } from "./fireDwell";

describe("held aircraft positions", () => {
  it("adds the server snapshot age so an old position does not look new", () => {
    expect(positionAgeWithSnapshot(4, 90)).toBe(94);
  });

  it("does not turn a 15-minute outage into working time near a fire", () => {
    const start = 1_700_000_000_000;
    const samples = [];
    for (let sec = 0; sec <= 15 * 60; sec += 5) {
      samples.push({ lat: 39.5, lon: -120.1, seen: 3, ts: start + sec * 1000 });
    }
    const minutes = dwellMinutesForSamples(samples);
    expect(minutes).toBe(0);
    expect(minutes).toBeLessThan(6);
  });
});
