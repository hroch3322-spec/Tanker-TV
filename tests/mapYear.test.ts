import { describe, expect, it } from "vitest";
import { datesNotLoaded, daysOffLabel, mapClosedNote, mapDatesLabel, mapStatus, onMap, tankerMapNote } from "../src/lib/mapdates";
import bases from "../src/data/bases.json";
import fleet from "../src/data/fleet.json";
import type { Base, Tail } from "../src/types";

const B = bases as Base[];
const F = fleet as Tail[];

const ZONES = [
  ["Eastern", "America/New_York"],
  ["Mountain", "America/Denver"],
  ["Alaska", "America/Anchorage"],
] as const;

function local(zone: string, isoLocal: string): Date {
  const guess = new Date(isoLocal + "Z");
  const shown = guess.toLocaleString("en-US", { timeZone: zone, hour12: false });
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC", hour12: false }));
  const there = new Date(shown);
  return new Date(guess.getTime() + (utc.getTime() - there.getTime()));
}

describe("MAP year", () => {
  const yearEnd = { mp: [["2026-03-01", "2026-12-31"]] as [string, string][] };
  const cross = { mp: [["2026-12-10", "2027-01-15"]] as [string, string][] };
  const both = { mp: [["2026-03-01", "2026-10-15"], ["2027-02-01", "2027-10-15"]] as [string, string][] };

  it("stays open through Dec 31 and says dates not loaded after midnight in each zone", () => {
    for (const [, zone] of ZONES) {
      const before = local(zone, "2026-12-31T23:59:00");
      const after = local(zone, "2027-01-01T00:01:00");
      expect(mapStatus(yearEnd, before, zone)).toBe("open");
      expect(onMap(yearEnd, before, zone)).toBe(true);
      expect(mapStatus(yearEnd, after, zone)).toBe("missing");
      expect(onMap(yearEnd, after, zone)).toBeNull();
      expect(datesNotLoaded(after, zone)).toBe("2027 dates not loaded");
      expect(mapClosedNote(yearEnd, after, zone)).toBe("2027 dates not loaded");
      expect(tankerMapNote(yearEnd, after, zone)).toBe("2027 dates not loaded");
      expect(mapClosedNote(yearEnd, after, zone)).not.toMatch(/Closed|Off MAP|Open/);
    }
  });

  it("keeps a window that crosses New Year open on Jan 10 and not loaded on Jan 20", () => {
    const jan10 = new Date("2027-01-10T18:00:00Z");
    const jan20 = new Date("2027-01-20T18:00:00Z");
    expect(mapStatus(cross, jan10, "America/Denver")).toBe("open");
    expect(mapStatus(cross, jan20, "America/Denver")).toBe("missing");
    expect(mapDatesLabel(cross, jan20, "America/Denver")).toBe("2027 dates not loaded");
  });

  it("uses this year's windows on a base that already has next year", () => {
    const jan5 = new Date("2027-01-05T18:00:00Z");
    const mar1 = new Date("2027-03-01T18:00:00Z");
    const dec1 = new Date("2027-12-01T18:00:00Z");
    expect(mapStatus(both, jan5, "America/Denver")).toBe("closed");
    expect(mapClosedNote(both, jan5, "America/Denver")).toBe("Closed. MAP starts Feb 1, 2027.");
    expect(mapDatesLabel(both, jan5, "America/Denver")).toBe("Feb 1 – Oct 15, 2027");
    expect(mapStatus(both, mar1, "America/Denver")).toBe("open");
    expect(mapStatus(both, dec1, "America/Denver")).toBe("closed");
    expect(mapDatesLabel(both, dec1, "America/Denver")).not.toContain("2026");
  });

  it("treats an empty list as dates not loaded and leaves a record with no dates alone", () => {
    const jan2 = new Date("2027-01-02T18:00:00Z");
    expect(mapStatus({ mp: [] }, jan2, "America/Denver")).toBe("missing");
    expect(mapDatesLabel({ mp: [] }, jan2, "America/Denver")).toBe("2027 dates not loaded");
    expect(mapStatus({}, jan2, "America/Denver")).toBe("none");
    expect(onMap({}, jan2, "America/Denver")).toBeNull();
    expect(mapDatesLabel({}, jan2, "America/Denver")).toBeNull();
    expect(mapClosedNote({}, jan2, "America/Denver")).toBeNull();
  });

  it("labels only this year's days off", () => {
    const jan2 = new Date("2027-01-02T18:00:00Z");
    expect(daysOffLabel({ do: ["2026-06-03", "2026-06-10"] }, jan2, "America/Denver")).toBe("2027 days off not loaded");
    expect(daysOffLabel({ do: ["2026-06-03", "2027-06-02"] }, jan2, "America/Denver")).toBe("Wednesday");
    expect(daysOffLabel({ staff7: true, do: ["2026-06-03"] }, jan2, "America/Denver")).toBe("7 day staffing");
  });

  it("does not change December 2026 board labels for the bundled roster", () => {
    const dec = new Date("2026-12-15T18:00:00Z");
    for (const base of B) {
      const status = mapStatus(base, dec, "America/Denver");
      if (base.mp == null) expect(status).toBe("none");
      else if (!base.mp.length) expect(status).toBe("missing");
      else if (base.mp.some(([a, c]) => "2026-12-15" >= a && "2026-12-15" <= c)) expect(status).toBe("open");
      else expect(status).toBe("closed");
      if (base.mp?.length) expect(mapDatesLabel(base, dec, "America/Denver")).not.toMatch(/dates not loaded/);
    }
    for (const tail of F) {
      if (!tail.mp) expect(mapStatus(tail, dec, "America/Denver")).toBe("none");
      else expect(mapStatus(tail, dec, "America/Denver")).not.toBe("missing");
    }
  });
});
