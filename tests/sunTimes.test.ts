import { describe, expect, it } from "vitest";
import { dayLight, lowLightFor, seatLight, seatReturn } from "../src/lib/lowLight";
import { dropCutoff, fmtClock, solarTimes } from "../src/lib/solar";
import { terminatorBands } from "../src/lib/terminator";
import { ETE_MODELS } from "../src/lib/ete";
import { USNO } from "./fixtures/usno-sun";

const MIN = 60000;

/** Longitude where the drawn sunset edge crosses `lat`, nearest `lon`. */
function drawnLon(f: GeoJSON.Feature, lat: number, lon: number): number {
  const line = (f.geometry as GeoJSON.MultiLineString).coordinates[2];
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i - 1], [x2, y2] = line[i];
    if (lat >= y1 && lat <= y2 && y2 > y1) {
      const x = x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1);
      return lon + ((((x - lon) % 360) + 540) % 360) - 180;
    }
  }
  throw new Error("no crossing");
}

function crossing(key: "sunsetLine" | "pumpkinLine", lat: number, lon: number, guess: number): number {
  let t = guess;
  for (let i = 0; i < 3; i++) t += (drawnLon(terminatorBands(new Date(t))[key], lat, lon) - lon) * 4 * MIN;
  return t;
}

describe("sun times", () => {
  it("gives every ETE note its own symbol", () => {
    const syms = ETE_MODELS.filter((m) => m.note).map((m) => m.sym);
    expect(syms.every(Boolean)).toBe(true);
    expect(new Set(syms).size).toBe(syms.length);
  });

  it("match the U.S. Naval Observatory", () => {
    for (const [name, lat, lon, zone, off, date, want] of USNO) {
      const s = solarTimes(lat, lon, new Date(Date.parse(date + "T12:00:00Z") - off * 60 * MIN), zone);
      [s.civilStart, s.sunrise, s.sunset, s.civilEnd].forEach((got, i) => {
        const w = want[i];
        if (!w) return expect(got, `${name} ${date}`).toBe(null);
        const ref = Date.parse(`${date}T${w}:00Z`) - off * 60 * MIN;
        expect(Math.abs(+got! - ref) / MIN, `${name} ${date} #${i}`).toBeLessThanOrEqual(name === "Fairbanks" ? 2 : 1);
      });
    }
  });

  it("match where the drawn overlay crosses", () => {
    for (const [name, lat, lon, zone, off, date] of USNO) {
      const s = solarTimes(lat, lon, new Date(Date.parse(date + "T12:00:00Z") - off * 60 * MIN), zone);
      expect(Math.abs(crossing("sunsetLine", lat, lon, +s.sunset! - 3 * MIN) - +s.sunset!), `${name} ${date}`).toBeLessThan(MIN);
      expect(Math.abs(crossing("pumpkinLine", lat, lon, +s.pumpkin! + 3 * MIN) - +s.pumpkin!), `${name} ${date}`).toBeLessThan(MIN);
    }
  });

  it("handles polar days and the date line", () => {
    const z = "America/Anchorage";
    expect(solarTimes(71.3, -156.8, new Date("2026-06-21T21:00:00Z"), z).sunset).toBe(null);
    expect(solarTimes(71.3, -156.8, new Date("2026-12-21T21:00:00Z"), z).sunrise).toBe(null);
    for (const d of ["2026-03-20T12:00:00Z", "2026-03-20T00:07:00Z", "2026-09-22T23:55:00Z", "2026-06-21T00:00:00Z"]) {
      const b = terminatorBands(new Date(d));
      const xs = (b.afterSunset.geometry as GeoJSON.MultiPolygon).coordinates.flat(2).map((p) => p[0]);
      expect(Math.min(...xs)).toBeLessThan(-180);
      expect(Math.max(...xs)).toBeGreaterThan(180);
    }
    for (const lon of [179.9, -179.9]) {
      const s = solarTimes(52, lon, new Date("2026-09-22T23:00:00Z"), "America/Adak");
      expect(Math.abs(crossing("sunsetLine", 52, lon, +s.sunset!) - +s.sunset!)).toBeLessThan(MIN);
    }
  });

  it("feeds the same times to the cutoff, banner, and SEAT limits", () => {
    const w = new Date("2026-09-04T20:00:00Z"), z = "America/Anchorage";
    const s = solarTimes(64.815, -147.856, w, z);
    expect(dropCutoff(s, true)).toEqual(dayLight(s, true)!.cutoff);
    expect(dropCutoff(s, false)).toEqual(dayLight(s, false)!.cutoff);
    expect(lowLightFor(dayLight(s, true), [{ arr: s.sunset!, who: "x" }], { alaska: true })!.here[0]).toContain(fmtClock(s.sunset, z));
    const b = { c: "FAI", n: "Fairbanks", la: 64.815, lo: -147.856, s: true };
    expect(seatReturn(seatLight([b], [64.5, -149.5], w, () => z, () => true)!, w, b, 40, 170).lines[0]).toContain(fmtClock(s.pumpkin, z));
  });
});
