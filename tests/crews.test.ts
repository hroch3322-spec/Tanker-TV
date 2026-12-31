import { describe, expect, it } from "vitest";
import {
  callSignOnDay,
  canBeGreen,
  checkCrewImportRow,
  cleanInitials,
  crewOnDay,
  mapDaysFromEnd,
  mapEndFromDays,
  migrateSplit,
  phoneDay,
  planCrewImport,
  resolveFleet,
  spokenCallSign,
  supervisionLabel,
  todayRole,
} from "../src/lib/crews.mjs";
import fleet from "../src/data/fleet.json";

const lead = (extra: Record<string, unknown> = {}) => ({
  id: "L-15",
  k: "lead",
  q: { lead: true, asm: true, training: false, maffs: false },
  onboard: { pic: "Z Z", aits: "Z Y" },
  ...extra,
});

describe("crew numbers and qualifications", () => {
  it("splits bundled leads and air attacks without dropping the current tail", () => {
    const split = migrateSplit(fleet as object[]);
    const resolved = resolveFleet(fleet as object[], split);
    const before = (fleet as { id: string; r: string; h: string; k: string; mp?: unknown; do?: unknown; spd?: number }[]).filter((row) => row.k === "lead" || row.k === "aa");
    expect(before.length).toBe(78);
    for (const row of before) {
      const now = resolved.find((item) => item.id === row.id);
      expect(now?.r).toBe(row.r);
      expect(now?.h).toBe(row.h);
      expect(now?.mp).toEqual(row.mp);
      expect(now?.do).toEqual(row.do);
      expect(now?.spd).toBe(row.spd);
    }
    expect(resolved.filter((row) => row.k !== "lead" && row.k !== "aa").length).toBe((fleet as { k: string }[]).filter((row) => row.k !== "lead" && row.k !== "aa").length);
  });

  it("keeps the old call sign before a tail trade and the new one after", () => {
    const assigns = [
      { cs: "L-12", h: "aaaaaa", r: "N111AA", from: "2000-01-01", to: "2026-09-20" },
      { cs: "L-79", h: "bbbbbb", r: "N222BB", from: "2000-01-01", to: "2026-09-20" },
      { cs: "L-12", h: "bbbbbb", r: "N222BB", from: "2026-09-20", to: null },
      { cs: "L-79", h: "aaaaaa", r: "N111AA", from: "2026-09-20", to: null },
    ];
    expect(callSignOnDay(assigns, "aaaaaa", "2026-09-19", "")).toBe("L-12");
    expect(callSignOnDay(assigns, "bbbbbb", "2026-09-19", "")).toBe("L-79");
    expect(callSignOnDay(assigns, "aaaaaa", "2026-09-20", "")).toBe("L-79");
    expect(callSignOnDay(assigns, "bbbbbb", "2026-09-20", "")).toBe("L-12");
  });

  it("reads every qualification row, with and without an AITS, and MAFFS only with M", () => {
    expect(todayRole(lead())).toBe("asm");
    expect(todayRole(lead({ onboard: { pic: "Z Z" } }))).toBe("leadplane");
    expect(todayRole(lead({ q: { lead: true, asm: false } }))).toBe("leadplane");
    expect(todayRole(lead({ q: { lead: true, asm: false, training: true }, onboard: { aits: "Z Y", instructor: "Z" } }))).toBe("leadplane");
    expect(todayRole({ id: "L-15", k: "lead", q: {} })).toBe("unknown");
    expect(canBeGreen(lead({ q: { lead: true, training: true } }))).toBe(true);
    expect(supervisionLabel(lead())).toBe("Bravo 1-5, ASM");
    expect(supervisionLabel(lead({ onboard: {} }))).toBe("Lead 1-5, Lead");
    expect(spokenCallSign("K-5", "asm")).toBe("K-5");
    expect(spokenCallSign("C-7", "leadplane")).toBe("C-7");
    expect(spokenCallSign("A-10", "asm")).toBe("A-10");
    expect(lead({ q: { maffs: true } }).q.maffs).toBe(true);
    expect(todayRole(lead({ q: { lead: true, maffs: false } }))).toBe("leadplane");
  });

  it("counts a MAP from the start date as day 1, across a leap day and a year end", () => {
    expect(mapEndFromDays("2028-02-28", 3)).toBe("2028-03-01");
    expect(mapDaysFromEnd("2028-02-28", "2028-03-01")).toBe(3);
    expect(mapEndFromDays("2026-12-30", 4)).toBe("2027-01-02");
    expect(mapDaysFromEnd("2026-09-01", "2026-12-29")).toBe(120);
    expect(mapEndFromDays("2026-09-01", 120)).toBe("2026-12-29");
  });

  it("keeps only the crew that has started, including one entered ahead of a day off", () => {
    const history = [
      { starts: "2026-09-01", positions: { pic: "Z Z" } },
      { starts: "2026-09-20", positions: { pic: "Y Y" } },
    ];
    expect(crewOnDay(history, "2026-09-09")?.positions).toEqual({ pic: "Z Z" });
    expect(crewOnDay(history, "2026-09-20")?.positions).toEqual({ pic: "Y Y" });
  });

  it("refuses names longer than initials and plans a crew import", () => {
    expect(cleanInitials("Z Z").text).toBe("Z Z");
    expect(cleanInitials("Z").text).toBe("Z");
    expect(cleanInitials("Zed").error).toBeTruthy();
    const file = {
      src: "made up",
      asOf: "2026-09-23",
      crews: [
        { cs: "L-99", kind: "lead", q: { lead: true, asm: true }, pilot: "Z Z", aits: "Z Y", tail: "N12345", base: "COS" },
        { cs: "S-999", kind: "scooper", manager: "Z" },
      ],
    };
    const plan = planCrewImport(file, {});
    expect(plan.added).toHaveLength(2);
    const again = planCrewImport(file, { "L-99": { r: "N12345", q: { lead: true, maffs: false, asm: true, evaluator: false, finalEvaluator: false, training: false, recurrentDue: false, contractAtp: false, stateInstructorOnly: false }, onboard: { pic: "Z Z", aits: "Z Y" } }, "S-999": { r: "", onboard: { manager: "Z" } } });
    expect(again.changed.length + again.added.length).toBe(0);
    const missingNames = planCrewImport(file, { "L-99": { r: "N12345", q: { lead: true, maffs: false, asm: true, evaluator: false, finalEvaluator: false, training: false, recurrentDue: false, contractAtp: false, stateInstructorOnly: false } }, "S-999": { r: "" } });
    expect(missingNames.changed.length).toBe(2);
    expect(checkCrewImportRow({ cs: "L-99", kind: "lead", pilot: "Zed" }).error).toMatch(/initials/);
    const moved = planCrewImport({
      src: "made up",
      asOf: "2026-09-23",
      crews: [
        { cs: "L-12", kind: "lead", tail: "N222BB" },
        { cs: "L-79", kind: "lead", tail: "N111AA" },
      ],
    }, { "L-12": { id: "L-12", r: "N111AA" }, "L-79": { id: "L-79", r: "N222BB" } });
    expect(moved.moves).toEqual([
      { tail: "N222BB", from: "L-79", to: "L-12" },
      { tail: "N111AA", from: "L-12", to: "L-79" },
    ]);
  });

  it("uses the phone day, not the UTC day", () => {
    const evening = new Date("2026-12-30T03:57:00Z");
    expect(phoneDay(evening, "America/Denver")).toBe("2026-12-29");
    expect(phoneDay(evening, "America/Anchorage")).toBe("2026-12-29");
    expect(phoneDay(new Date("2026-12-30T05:30:00Z"), "America/New_York")).toBe("2026-12-30");
  });
});
