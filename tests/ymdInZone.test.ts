import { describe, expect, it } from "vitest";
import { ymdInZone } from "../src/lib/mapdates";

const ZONES = ["America/New_York", "America/Denver", "America/Anchorage"] as const;

function oldFormatters(): Map<string, Intl.DateTimeFormat> {
  const formatters = new Map<string, Intl.DateTimeFormat>();
  for (const zone of ZONES) {
    formatters.set(zone, new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }));
  }
  return formatters;
}

function localMidnight(day: string, formatter: Intl.DateTimeFormat): number {
  const noon = Date.parse(day + "T12:00:00Z");
  for (let hour = -14; hour <= 14; hour++) {
    const start = noon + hour * 3600000;
    if (formatter.format(new Date(start)) === day && formatter.format(new Date(start - 60000)) !== day) return start;
  }
  throw new Error("no local midnight for " + day);
}

function eachDay(year: number): string[] {
  const days: string[] = [];
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  for (let ms = start; ms < end; ms += 86400000) days.push(new Date(ms).toISOString().slice(0, 10));
  return days;
}

describe("ymdInZone", () => {
  it("matches the old date answer around local midnight in 2026 and 2027", () => {
    const formatters = oldFormatters();
    const sample = new Date("2026-06-03T07:00:00Z");
    for (const zone of ZONES) {
      expect(formatters.get(zone)!.format(sample)).toBe(sample.toLocaleDateString("en-CA", { timeZone: zone }));
    }
    const days = [...eachDay(2026), ...eachDay(2027)];
    for (const zone of ZONES) {
      const formatter = formatters.get(zone)!;
      for (const day of days) {
        const midnight = localMidnight(day, formatter);
        for (const when of [new Date(midnight - 60000), new Date(midnight + 60000)]) {
          expect(ymdInZone(when, zone), `${zone} ${when.toISOString()}`).toBe(formatter.format(when));
        }
      }
    }
    const bad = new Date("not a date");
    expect(ymdInZone(bad, "America/Denver")).toBe("Invalid Date");
    expect(bad.toLocaleDateString("en-CA", { timeZone: "America/Denver" })).toBe("Invalid Date");
  });
});
