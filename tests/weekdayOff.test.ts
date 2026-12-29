import { describe, expect, it } from "vitest";
import { daysOffLabel, isDayOff, mapFirstDayNotes, staleFirstDaySkips, weekdayOffLabel, weekdayRowsWords } from "../src/lib/mapdates";
import fleet from "../src/data/fleet.json";
import type { Tail } from "../src/types";

const F = fleet as Tail[];
const ZONES = ["America/New_York", "America/Denver", "America/Anchorage"] as const;

function local(zone: string, isoLocal: string): Date {
  const guess = new Date(isoLocal + "Z");
  const shown = guess.toLocaleString("en-US", { timeZone: zone, hour12: false });
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC", hour12: false }));
  const there = new Date(shown);
  return new Date(guess.getTime() + (utc.getTime() - there.getTime()));
}

describe("weekday days off", () => {
  it("marks each weekday just before and after midnight in three zones", () => {
    for (const zone of ZONES) {
      for (let day = 0; day < 7; day++) {
        const ship = { mp: [["2026-01-01", "2026-12-31"]] as [string, string][], wk: [{ days: [day] }] };
        const before = local(zone, "2026-06-03T23:59:00");
        const after = local(zone, "2026-06-04T00:01:00");
        const beforeDay = before.toLocaleDateString("en-US", { timeZone: zone, weekday: "short" });
        expect(isDayOff(ship, before, zone)).toBe(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day] === beforeDay);
        const afterDay = after.toLocaleDateString("en-US", { timeZone: zone, weekday: "short" });
        expect(isDayOff(ship, after, zone)).toBe(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day] === afterDay);
      }
    }
  });

  it("allows two weekdays, a change on Sep 9, and added or skipped dates", () => {
    const ship = {
      mp: [["2027-01-01", "2027-12-31"]] as [string, string][],
      wk: [{ days: [2, 4] }, { from: "2027-09-09", days: [1] }],
      wkAdd: ["2027-09-10"],
      wkSkip: ["2027-09-14"],
    };
    expect(isDayOff(ship, new Date("2027-09-07T18:00:00Z"), "America/Denver")).toBe(true);
    expect(isDayOff(ship, new Date("2027-09-08T18:00:00Z"), "America/Denver")).toBe(false);
    expect(isDayOff(ship, new Date("2027-09-13T18:00:00Z"), "America/Denver")).toBe(true);
    expect(isDayOff(ship, new Date("2027-09-14T18:00:00Z"), "America/Denver")).toBe(false);
    expect(isDayOff(ship, new Date("2027-09-10T18:00:00Z"), "America/Denver")).toBe(true);
    expect(weekdayOffLabel(ship, new Date("2027-09-07T18:00:00Z"), "America/Denver")).toBe("Off every Tuesday and Thursday while on MAP. Monday starting Sep 9.");
  });

  it("follows moved MAP dates, counts every week with no MAP, and waits when this year's dates are missing", () => {
    const ship = { wk: [{ days: [3] }], mp: [["2027-06-01", "2027-06-30"]] as [string, string][] };
    expect(isDayOff(ship, new Date("2027-06-02T18:00:00Z"), "America/Denver")).toBe(true);
    ship.mp = [["2027-07-01", "2027-07-31"]];
    expect(isDayOff(ship, new Date("2027-06-02T18:00:00Z"), "America/Denver")).toBe(false);
    expect(isDayOff(ship, new Date("2027-07-07T18:00:00Z"), "America/Denver")).toBe(true);
    expect(isDayOff({ wk: [{ days: [3] }] }, new Date("2027-06-02T18:00:00Z"), "America/Denver")).toBe(true);
    const old = { wk: [{ days: [3] }], mp: [["2026-01-01", "2026-12-31"]] as [string, string][] };
    expect(isDayOff(old, new Date("2027-01-06T18:00:00Z"), "America/Denver")).toBe(false);
    expect(weekdayOffLabel(old, new Date("2027-01-06T18:00:00Z"), "America/Denver")).toBe("Off every Wednesday while on MAP");
    old.mp = [["2026-01-01", "2026-12-31"], ["2027-01-01", "2027-12-31"]];
    expect(isDayOff(old, new Date("2027-01-06T18:00:00Z"), "America/Denver")).toBe(true);
  });

  it("shows the weekday row in effect today and the coming change", () => {
    const ship = { mp: [["2026-06-01", "2026-12-31"]] as [string, string][], wk: [{ days: [2] }, { from: "2026-12-20", days: [1] }] };
    expect(daysOffLabel(ship, new Date("2026-12-19T18:00:00Z"), "America/Denver")).toBe("Off every Tuesday while on MAP. Monday starting Dec 20.");
    expect(daysOffLabel(ship, new Date("2026-12-20T18:00:00Z"), "America/Denver")).toBe("Off every Monday while on MAP");
    expect(weekdayRowsWords(ship)).toBe("Off every Tuesday while on MAP. Monday starting Dec 20, 2026");
  });

  it("notes a Monday MAP start, skips that day, and clears the note when the start moves", () => {
    const ship: { mp: [string, string][]; wk: { days: number[] }[]; wkSkip?: string[] } = { mp: [["2027-02-01", "2027-03-31"]], wk: [{ days: [1] }] };
    expect(mapFirstDayNotes(ship)).toEqual([{ day: "2027-02-01", text: "Mon, Feb 1 is the first day of the MAP and a day off." }]);
    ship.wkSkip = ["2027-02-01"];
    expect(mapFirstDayNotes(ship)).toEqual([]);
    expect(isDayOff(ship, new Date("2027-02-01T18:00:00Z"), "America/Denver")).toBe(false);
    expect(isDayOff(ship, new Date("2027-02-08T18:00:00Z"), "America/Denver")).toBe(true);
    ship.mp = [["2027-02-03", "2027-03-31"]];
    expect(mapFirstDayNotes(ship)).toEqual([]);
    expect(staleFirstDaySkips(["2027-02-01"], ["2027-02-03"])).toEqual(["2027-02-01"]);
  });

  it("keeps every 2026 day-off answer for the bundled roster", () => {
    for (const tail of F) {
      for (let month = 1; month <= 12; month++) {
        const last = new Date(Date.UTC(2026, month, 0)).getUTCDate();
        for (let day = 1; day <= last; day++) {
          const iso = `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const when = new Date(iso + "T18:00:00Z");
          expect(isDayOff(tail, when, "America/Denver"), `${tail.id} ${iso}`).toBe(!!tail.do?.includes(iso));
        }
      }
    }
  }, 20000);
});
