import { describe, expect, it } from "vitest";
import { dwellMinutesForSamples, positionAgeWithSnapshot } from "./fireDwell";

describe("held aircraft positions", () => {
  it("adds the server snapshot age so an old position does not look new", () => {
    expect(positionAgeWithSnapshot(4, 90)).toBe(94);
  });

  it("does not count a frozen snapshot as new time near a fire", () => {
    const start = 1_700_000_000_000;
    const samples = [];
    for (let sec = 0; sec <= 15 * 60; sec += 5) {
      samples.push({ answerTime: start + sec * 1000, totalAgeSec: 3 + sec });
    }
    expect(dwellMinutesForSamples(samples)).toBe(0);
  });

  it("does not count the same position when only the age climbs", () => {
    const start = 1_700_000_000_000;
    const samples = [];
    for (let sec = 0; sec <= 15 * 60; sec += 5) {
      samples.push({ answerTime: start + sec * 1000, totalAgeSec: sec });
    }
    const minutes = dwellMinutesForSamples(samples);
    expect(minutes).toBe(0);
    expect(minutes).toBeLessThan(6);
  });

  it("still marks a real moving ship working at about 6 minutes", () => {
    const start = 1_700_000_000_000;
    const samples = [];
    for (let sec = 0; sec <= 6 * 60 + 5; sec += 5) {
      samples.push({ answerTime: start + sec * 1000, totalAgeSec: 1 });
    }
    const minutes = dwellMinutesForSamples(samples);
    expect(minutes).toBeGreaterThanOrEqual(6);
    expect(minutes).toBeLessThan(6.3);
  });
});
