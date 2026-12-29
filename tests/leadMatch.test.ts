import { describe, expect, it } from "vitest";
import { closestSupervision, type SupFix } from "../src/lib/aerial";
import {
  LEAD_AMBER_TEXT,
  LEAD_GREEN_TEXT,
  LEAD_UNKNOWN_TEXT,
  assessLeadMatch,
  leadDuty,
  leadEtaMin,
  leadOnSceneNow,
  earliestQualifiedLead,
  fireConflict,
  leadTimingTone,
  rankLeadAsm,
  tankerAvailableForEte,
  typicalLeadSpeed,
  type LeadFix,
  type LeadSight,
} from "../src/lib/leadAsm";
import fleet from "../src/data/fleet.json";
import type { Tail } from "../src/types";

const when = new Date("2026-07-15T18:00:00Z");
const openPoint = { feedStale: false, selected: { lat: 40, lon: -105, fire: null } };

function sight(over: Partial<LeadSight> = {}): LeadSight {
  return {
    id: "L-1",
    r: "N1",
    h: "a00001",
    mp: [["2026-06-01", "2026-10-01"]],
    do: ["2026-07-16"],
    lat: 40,
    lon: -105,
    ageSec: 30,
    airborne: true,
    onRamp: false,
    tz: "America/Denver",
    workingFire: null,
    ...over,
  };
}

describe("who can be matched", () => {
  it("leaves out a lead on a day off or off MAP in the lead's own time zone", () => {
    expect(leadDuty(sight(), when, "America/Denver")).toBe("on");
    expect(assessLeadMatch(sight({ do: ["2026-07-15"] }), when, openPoint).kept).toBe(false);
    expect(assessLeadMatch(sight({ mp: [["2026-08-01", "2026-09-01"]] }), when, openPoint).kept).toBe(false);
  });

  it("uses each lead's own date around midnight", () => {
    const midnight = new Date("2026-07-16T06:30:00Z");
    const denver = sight({ do: ["2026-07-16"], tz: "America/Denver" });
    const pacific = sight({ do: ["2026-07-16"], tz: "America/Los_Angeles" });
    expect(leadDuty(denver, midnight, denver.tz)).toBe("off");
    expect(leadDuty(pacific, midnight, pacific.tz)).toBe("on");
  });

  it("keeps a lead with no MAP or days off, labels duty unknown, and cannot produce green", () => {
    const missingMap = assessLeadMatch(sight({ mp: undefined }), when, openPoint);
    const missingDays = assessLeadMatch(sight({ do: undefined }), when, openPoint);
    expect(missingMap.kept).toBe(true);
    expect(missingMap.notes).toContain("duty status unknown");
    expect(missingMap.canGreen).toBe(false);
    expect(missingDays.canGreen).toBe(false);
    expect(leadDuty(sight(), when, null)).toBe("unknown");
    expect(leadDuty(sight({ do: undefined, wk: [{ days: [3] }] }), when, "America/Denver")).toBe("off");
  });

  it("does not use an airborne position over 10 minutes old", () => {
    const old = assessLeadMatch(sight({ ageSec: 601 }), when, openPoint);
    expect(old.usePosition).toBe(false);
    expect(old.reasons).toContain("airborne position over 10 minutes old");
    expect(assessLeadMatch(sight({ ageSec: 600 }), when, openPoint).usePosition).toBe(true);
  });

  it("shows a ramp sighting and blocks green after 60 minutes", () => {
    const recent = assessLeadMatch(sight({ airborne: false, onRamp: true, ageSec: 120 }), when, openPoint);
    expect(recent.notes.some((n) => n.startsWith("last seen "))).toBe(true);
    expect(recent.canGreen).toBe(true);
    const old = assessLeadMatch(sight({ airborne: false, onRamp: true, ageSec: 3601 }), when, openPoint);
    expect(old.canGreen).toBe(false);
    expect(old.reasons).toContain("last seen over 60 minutes ago");
  });

  it("cannot produce green while the feed is stale or the lead is on another fire", () => {
    expect(assessLeadMatch(sight(), when, { feedStale: true, selected: openPoint.selected }).canGreen).toBe(false);
    const other = assessLeadMatch(
      sight({ workingFire: { id: "fire-b", name: "Other Fire", lat: 41, lon: -106 } }),
      when,
      { feedStale: false, selected: { lat: 40, lon: -105, fire: { id: "fire-a", name: "Hayden Pass", lat: 40, lon: -105 } } },
    );
    expect(other.notes).toContain("working a different fire");
    expect(other.canGreen).toBe(false);
    const unnamed = assessLeadMatch(
      sight({ workingFire: { id: "fire-b", name: "Other Fire", lat: 41.2, lon: -106 } }),
      when,
      openPoint,
    );
    expect(unnamed.notes).toContain("working a different fire");
    expect(unnamed.canGreen).toBe(false);
  });

  it("leaves leadMatch false out of matching and lists a missing N-number or hex as can't be tracked", () => {
    expect(assessLeadMatch(sight({ leadMatch: false }), when, openPoint).listed).toBe(false);
    const untracked = assessLeadMatch(sight({ r: "", h: "" }), when, openPoint);
    expect(untracked.listed).toBe(true);
    expect(untracked.reasons).toContain("can't be tracked");
    expect(untracked.canGreen).toBe(false);
    const held = (fleet as Tail[]).filter((t) => t.leadMatch === false).map((t) => t.id).sort();
    expect(held).toEqual(["A-10", "A-4", "A-5"]);
  });
});

describe("lead timing", () => {
  it("uses a typical speed only when the aircraft type is known", () => {
    expect(typicalLeadSpeed({ t: "Beechcraft King Air B200", sil: "BE20" })).toEqual({ spd: 284, typical: true });
    expect(typicalLeadSpeed({ t: "Leadplane" })).toBeNull();
    expect(typicalLeadSpeed({ t: "Leadplane", spd: 300 })).toEqual({ spd: 300, typical: false });
  });

  it("adds startup and does not add 10 minutes", () => {
    const ground: LeadFix = { id: "L-1", base: "BIL", lat: 40, lon: -105, spd: 200, launchMin: 12, airborne: false };
    expect(leadEtaMin(100, ground)).toBeCloseTo(42, 5);
    expect(leadEtaMin(100, { ...ground, launchMin: null })).toBeNull();
    expect(leadEtaMin(100, { ...ground, airborne: true, launchMin: null })).toBeCloseTo(30, 5);
  });

  it("uses the earliest qualified lead from the full list", () => {
    const ranked = [
      { fix: { id: "LATE-UNQUAL", canGreen: false }, eta: 8 },
      { fix: { id: "GOOD", canGreen: true }, eta: 12 },
      { fix: { id: "LATER", canGreen: true }, eta: 30 },
    ];
    expect(earliestQualifiedLead(ranked)?.fix.id).toBe("GOOD");
    expect(earliestQualifiedLead([{ fix: { id: "ONLY", canGreen: true }, eta: 40 }])?.eta).toBe(40);
  });

  it("ranks a farther but faster lead ahead of a closer slower one", () => {
    const fire: [number, number] = [40, -105];
    const leads: LeadFix[] = [
      { id: "SLOW", base: "A", lat: 40.2, lon: -105, spd: 80, launchMin: 0, airborne: true },
      { id: "FAST", base: "B", lat: 40.5, lon: -105, spd: 360, launchMin: 0, airborne: true },
    ];
    const { ranked } = rankLeadAsm(leads, fire[0], fire[1]);
    expect(ranked[0].fix.id).toBe("FAST");
    expect(ranked[0].dist).toBeGreaterThan(ranked[1].dist);
  });

  it("treats an exact tie as not ahead, and under 5 minutes as close", () => {
    expect(leadTimingTone(20, 20)).toBe("hold");
    expect(leadTimingTone(16, 20)).toBe("amber");
    expect(leadTimingTone(15, 20)).toBe("ahead");
    expect(leadTimingTone(21, 20)).toBe("hold");
    expect(LEAD_GREEN_TEXT).toBe("Lead/ASM estimated to arrive first, confirm with dispatch");
    expect(LEAD_AMBER_TEXT).toBe("Timing is close, confirm with dispatch");
    expect(LEAD_UNKNOWN_TEXT).toBe("Lead/ASM timing unknown, confirm with dispatch");
    expect(LEAD_GREEN_TEXT).not.toContain("on scene before airtanker");
  });

  it("counts a lead on scene only when it is airborne within 10 NM on a current position", () => {
    const fireLa = 40;
    const fireLo = -105;
    expect(leadOnSceneNow({ lat: 40.05, lon: -105, airborne: true, ageSec: 60 }, fireLa, fireLo, false)).toBe(true);
    expect(leadOnSceneNow({ lat: 40.05, lon: -105, airborne: true, ageSec: 601 }, fireLa, fireLo, false)).toBe(false);
    expect(leadOnSceneNow({ lat: 40.05, lon: -105, airborne: false, ageSec: 60 }, fireLa, fireLo, false)).toBe(false);
    expect(leadOnSceneNow({ lat: 40.05, lon: -105, airborne: true, ageSec: 60 }, fireLa, fireLo, true)).toBe(false);
    expect(leadOnSceneNow({ lat: 40.4, lon: -105, airborne: true, ageSec: 60 }, fireLa, fireLo, false)).toBe(false);
  });
});

describe("ETE availability", () => {
  it("does not list a tanker that is off MAP in every zone when its own zone is unknown", () => {
    const tanker = { mp: [["2026-06-01", "2026-06-30"]] as [string, string][], do: ["2026-07-16"] };
    expect(tankerAvailableForEte(tanker, when, null)).toBe(false);
    expect(tankerAvailableForEte({ mp: [["2026-06-01", "2026-10-01"]], do: [] }, when, "America/Denver")).toBe(true);
  });
});

describe("sunset supervision order", () => {
  it("sorts by arrival time when the farther platform is faster", () => {
    const fixes: SupFix[] = [
      { id: "NEAR", kind: "Lead", where: "Airborne", lat: 40.2, lon: -105, spd: 80, gs: 80, airborne: true, launchMin: 0 },
      { id: "FAST", kind: "Air Attack", where: "Airborne", lat: 40.5, lon: -105, spd: 360, gs: 360, airborne: true, launchMin: 0 },
    ];
    const closest = closestSupervision(fixes, 40, -105);
    expect(closest.map((r) => r.fix.id)).toEqual(["FAST", "NEAR"]);
  });
});
