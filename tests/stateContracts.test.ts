import { describe, expect, it } from "vitest";
import { assessLeadMatch, contractCheck, earliestQualifiedLead, tankerAvailableForEte, type LeadSight } from "../src/lib/leadAsm";
import { daysOffLabel, dutyStatus, isDayOff, mapFirstDayNotes, type MapCal } from "../src/lib/mapdates";
import { contractError } from "../src/lib/roster-rules.mjs";
import { buildTacReport, formatTacReport, type TacShip } from "../src/lib/tac";

const TX = "America/Chicago";
const tx = { st: "TX", from: "2027-01-05", to: "2027-03-31" };
const noon = (d: string) => new Date(d + "T18:00:00Z");

describe("duty status", () => {
  const at = noon("2027-02-01");
  it("covers each combination", () => {
    expect(dutyStatus({ mp: [["2027-01-01", "2027-06-01"]] }, at, TX)).toMatchObject({ duty: "On MAP", states: [], check: "" });
    expect(dutyStatus({ mp: [["2027-06-01", "2027-09-01"]], sc: [tx] }, at, TX)).toMatchObject({ duty: "TX contract", contractOnly: true, lines: ["Texas contract Jan 5 - Mar 31, 2027"] });
    expect(dutyStatus({ mp: [["2027-01-01", "2027-06-01"]], sc: [tx] }, at, TX)).toMatchObject({ duty: "On MAP · TX contract", contractOnly: false, check: "" });
    expect(dutyStatus({ mp: [["2027-06-01", "2027-09-01"]], sc: [{ ...tx, from: "2026-01-01", to: "2026-02-01" }] }, at, TX)).toMatchObject({ duty: "Off MAP", upcoming: "" });
    expect(dutyStatus({ sc: [tx] }, noon("2027-01-04"), TX)).toMatchObject({ duty: "—", upcoming: "Texas contract starts Jan 5, 2027." });
  });

  it("turns over at local midnight", () => {
    for (const [tz, midnight] of [[TX, "2027-01-05T06:00:00Z"], ["America/Anchorage", "2027-01-05T09:00:00Z"]]) {
      const t = Date.parse(midnight);
      expect(dutyStatus({ sc: [tx] }, new Date(t - 60000), tz).states).toEqual([]);
      expect(dutyStatus({ sc: [tx] }, new Date(t + 60000), tz).states).toEqual(["TX"]);
    }
  });

  it("crosses the year and then ends", () => {
    const cal: MapCal = { mp: [["2026-05-01", "2026-09-30"]], sc: [{ st: "TX", from: "2026-11-01", to: "2027-03-31" }] };
    for (const d of ["2026-12-31", "2027-01-01", "2027-03-31"]) expect(dutyStatus(cal, noon(d), TX).duty).toBe("TX contract");
    expect(dutyStatus(cal, noon("2027-04-01"), TX).duty).toBe("2027 dates not loaded");
    expect(dutyStatus(cal, noon("2027-12-01"), TX).states).toEqual([]);
  });

  it("applies weekday days off during the contract only", () => {
    const cal: MapCal = { mp: [["2027-06-01", "2027-09-30"]], sc: [tx], wk: [{ days: [3] }] };
    expect(isDayOff(cal, noon("2027-03-31"), TX)).toBe(true);
    expect(isDayOff(cal, noon("2027-04-07"), TX)).toBe(false);
    expect(isDayOff({ sc: [tx], wk: [{ days: [3] }] }, noon("2027-04-07"), TX)).toBe(false);
    expect(daysOffLabel(cal, noon("2027-02-01"), TX)).toBe("Off every Wednesday while on MAP or contract");
    expect(mapFirstDayNotes({ sc: [{ ...tx, from: "2026-01-05" }], wk: [{ days: [1] }] })[0].text).toBe("Mon, Jan 5 is the first day of the TX contract and a day off.");
  });
});

describe("matching and ETE", () => {
  const when = noon("2027-02-01");
  const sight: LeadSight = { id: "L-1", r: "N1", h: "a00001", mp: [["2027-06-01", "2027-10-01"]], sc: [tx], staff7: true, lat: 40, lon: -105, ageSec: 30, airborne: true, onRamp: false, tz: TX, workingFire: null };
  const opts = { feedStale: false, selected: { lat: 40, lon: -105, fire: null } };

  it("lists a contracted lead but never goes green", () => {
    for (const mp of [sight.mp, undefined, [["2026-06-01", "2026-10-01"]] as [string, string][]]) {
      const m = assessLeadMatch({ ...sight, mp }, when, opts);
      expect(m).toMatchObject({ kept: true, usePosition: true, canGreen: false });
      expect(m.notes).toContain("TX contract, check availability");
      expect(earliestQualifiedLead([{ fix: m, eta: 5 }])).toBe(null);
    }
    expect(assessLeadMatch({ ...sight, mp: [["2027-01-01", "2027-10-01"]] }, when, opts).canGreen).toBe(true);
  });

  it("keeps a contracted tanker in ETE with a warning", () => {
    expect(tankerAvailableForEte(sight, when, TX)).toBe(true);
    expect(contractCheck(sight, when, TX)).toBe("TX contract, check availability");
  });

  it("counts contracts in the Tac Report", () => {
    const s = (id: string, x: Partial<TacShip>): TacShip => ({ id, reg: "", type: "", daysOff: false, duty: "", where: "", atBase: "ABI", near: "ABI", area: "SACC", kind: "base", fleet: "lat", ...x });
    const r = buildTacReport("national", [{ code: "ABI", name: "A", gacc: "SACC", status: null, map: null }], [s("A", { onMap: true, duty: "On MAP" }), s("B", { onContract: true, duty: "TX contract" })]);
    const text = formatTacReport(r);
    expect(text).toContain("1 on MAP · 1 state contract");
    expect(text).toContain("\tB\tTX contract");
  });
});

it("checks contract rules", () => {
  expect(contractError([tx, { ...tx, st: "OK" }])).toBe(null);
  expect(contractError([tx, { ...tx, from: "2027-03-31", to: "2027-04-30" }])).toMatch(/overlap/);
  for (const st of ["ZZ", "", "<img src=x onerror=alert(1)>", "__proto__"]) expect(contractError([{ ...tx, st }])).toMatch(/state/);
  expect(contractError([{ ...tx, from: "2027-02-30" }])).toMatch(/real/);
  expect(contractError([{ ...tx, to: "2026-01-01" }])).toMatch(/ends before/);
  expect(contractError(Array(21).fill(tx))).toMatch(/20/);
});
