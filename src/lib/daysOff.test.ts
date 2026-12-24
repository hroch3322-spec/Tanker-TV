import { describe, expect, it } from "vitest";
import fleet from "../data/fleet.json";
import { daysOffOutsideMap, daysOffToSave, patternDaysOff, sameDaysOff } from "./daysOff";

describe("days off save", () => {
  it("leaves every aircraft's saved days off identical when nothing changed", () => {
    const changed = [];
    for (const tail of fleet as { id: string; do?: string[]; staff7?: boolean }[]) {
      if (!tail.do?.length) continue;
      const saved = daysOffToSave(tail.do, false);
      if (!sameDaysOff(saved, tail) || (saved.do || []).join(",") !== tail.do.join(",")) changed.push(tail.id);
    }
    expect(changed).toEqual([]);
  });

  it("keeps a day off outside the MAP and can preview a repeating pattern", () => {
    expect(daysOffOutsideMap(["2026-01-01", "2026-06-02"], [["2026-06-01", "2026-06-30"]])).toEqual(["2026-01-01"]);
    expect(patternDaysOff("2026-06-01", "2026-06-16", 12, 2)).toEqual(["2026-06-13", "2026-06-14"]);
    expect(daysOffToSave([], true)).toEqual({ staff7: true, do: [] });
    expect(daysOffToSave([], false)).toEqual({});
  });
});
