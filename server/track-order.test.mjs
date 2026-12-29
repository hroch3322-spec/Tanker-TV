import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("track draw order", () => {
  it("shows the chart before fitting the map", () => {
    const src = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("async function pickHistItem"), src.indexOf("async function showTodayTrack"));
    expect(fn.indexOf("drawChart(trackPoints)")).toBeGreaterThan(0);
    expect(fn.indexOf("drawChart(trackPoints)")).toBeLessThan(fn.indexOf("drawTrack(trackPoints"));
    expect(src).toContain("invalidateSize({ animate: false, pan: false })");
  });

  it("clears the HIST highlight when the chart closes", () => {
    const src = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("function clearTrack"), src.indexOf("function drawTrack"));
    expect(fn).toContain("paintHistory()");
  });
});
