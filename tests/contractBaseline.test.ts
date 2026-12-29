import { expect, it } from "vitest";
import fleet from "../src/data/fleet.json";
import type { Tail } from "../src/types";
import { assessLeadMatch, leadDuty, tankerAvailableForEte } from "../src/lib/leadAsm";
import { isDayOff, mapFirstDayNotes, mapStatus } from "../src/lib/mapdates";

// Fingerprint of every MAP, day off, and matching answer for the bundled roster,
// recorded before state contracts existed.
const BEFORE = "1bd39dea";

it("gives the same answers as before for aircraft without a state contract", () => {
  const tz = "America/Denver";
  const opts = { feedStale: false, selected: { lat: 40, lon: -105, fire: null } };
  const seen = new Set<string>();
  let h = 2166136261;
  const mix = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
  const days = Array.from({ length: 730 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i, 18)));
  for (const f of fleet as Tail[]) {
    const cal = { mp: f.mp, do: f.do, wk: f.wk, wkAdd: f.wkAdd, wkSkip: f.wkSkip, staff7: f.staff7 };
    const key = JSON.stringify(cal);
    if (seen.has(key)) continue;
    seen.add(key);
    mix(JSON.stringify(mapFirstDayNotes(cal)));
    const sight = { ...cal, id: "L-1", r: "N1", h: "a00001", lat: 40, lon: -105, ageSec: 30, airborne: true, onRamp: false, tz, workingFire: null };
    for (const d of days) {
      const m = assessLeadMatch(sight, d, opts);
      mix(`${mapStatus(cal, d, tz)}${+isDayOff(cal, d, tz)}${leadDuty(cal, d, tz)}${+tankerAvailableForEte(cal, d, tz)}${+m.kept}${+m.canGreen}${m.reasons.join()}`);
    }
  }
  expect((h >>> 0).toString(16)).toBe(BEFORE);
});
