import { describe, expect, it } from "vitest";
import { dwellMinutesForSamples, positionAgeWithSnapshot } from "./fireDwell";

function movingSamples(stepSec: number, untilSec: number) {
  const start = 1_700_000_000_000;
  const samples = [];
  for (let sec = 0; sec <= untilSec; sec += stepSec) {
    samples.push({ answerTime: start + sec * 1000, totalAgeSec: 1 });
  }
  return samples;
}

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
    expect(dwellMinutesForSamples(samples)).toBe(0);
  });

  for (const step of [1, 5, 10, 20, 30]) {
    it(`marks a real ship working at about 6 minutes with positions every ${step} seconds`, () => {
      const before = dwellMinutesForSamples(movingSamples(step, 6 * 60 - step));
      const atSix = dwellMinutesForSamples(movingSamples(step, 6 * 60));
      expect(before).toBeLessThan(6);
      expect(atSix).toBeGreaterThanOrEqual(6);
      expect(atSix).toBeLessThan(6 + step / 60 + 0.05);
    });
  }
});
