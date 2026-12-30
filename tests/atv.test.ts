import { describe, expect, it } from "vitest";
import { airportAt } from "../src/lib/airports";
import { matchFires, type FireQuery } from "../src/lib/fireSearch";
import { arrivesInSunsetSupervision, closestSupervision, SUNSET_SUPERVISION_MSG, supervisionEtaMin, supervisionKind, type SupFix } from "../src/lib/aerial";
import { aktpClears, fmtHM, leadEtaMin, leadNeed, rankLeadAsm, type LeadFix } from "../src/lib/leadAsm";
import { baseError, blankBase, blankTail, matchBase, matchTail, mergeBundledShapes, parseRoster, tailError, westLon } from "../src/lib/roster";
import { rankingBriefing, parseShareQuery, shareQuery } from "../src/lib/briefing";
import { buildTacReport, formatTacReport, typeCountText, unknownGaccs, type TacBaseRow, type TacShip } from "../src/lib/tac";
import { eteMinutes, eteModelFor } from "../src/lib/ete";
import { angDiff, brg, distNM, inAlaskaCoords, nearest } from "../src/lib/geo";
import { esc } from "../src/lib/html";
import { fmtAge, fmtETE, parsePos, positionAgeSec } from "../src/lib/parse";
import { selfTest } from "../src/lib/selftest";
import { filterFleet, kindOf, parseFilter, parseIds } from "../src/lib/fleetFilter";
import { baseHouseColor, daysOffFromWeekdays, daysOffLabel, isDayOff, mapClosedNote, mapDatesLabel, onMap, tankerMapNote, weekdaysIn } from "../src/lib/mapdates";
import { cruiseTas } from "../src/lib/cruise";
import { suggestError } from "../src/lib/suggest";
import { registryFill } from "../src/lib/registry";
import { keyFor, shapeKey, svg } from "../src/lib/silhouettes";
import { fmtClock, solarTimes } from "../src/lib/solar";
import { subsolarPoint, terminatorBands, terminatorLatAt } from "../src/lib/terminator";
import { BASE_TZ, tzFor } from "../src/lib/tz";
import bases from "../src/data/bases.json";
import fleet from "../src/data/fleet.json";
import usTimezones from "../src/data/us-timezones.json";
import type { Base, Tail } from "../src/types";

const B = bases as Base[];
const F = fleet as Tail[];

describe("data integrity", () => {
  it("passes the locked Jul 2026 baseline", () => {
    expect(selfTest(B, F)).toEqual([]);
  });

  it("includes LAT, VLAT, scooper, lead/ASM, and air attack tails", () => {
    const counts = { lat: 0, vlat: 0, scooper: 0, lead: 0, aa: 0, seat: 0, recon: 0 };
    for (const f of F) counts[kindOf(f)]++;
    expect(counts.lat).toBe(66);
    expect(counts.vlat).toBe(4);
    expect(counts.scooper).toBe(7);
    expect(counts.lead).toBe(33);
    expect(counts.aa).toBe(45);
    expect(F.some((f) => f.id === "AA-1VS" && f.r === "N71VS" && f.h === "a97ba0")).toBe(true);
    expect(F.some((f) => f.id === "S-261" && f.r === "N392AC")).toBe(true);
    expect(F.some((f) => f.id === "L-12" && f.r === "N160HE")).toBe(true);
    expect(F.some((f) => f.id === "AA402" && f.r === "N711PB")).toBe(true);
    expect(F.some((f) => f.id === "T-70" && f.r === "N427DF" && f.h === "a515f1" && f.o === "Cal Fire")).toBe(true);
    expect(F.some((f) => f.id === "T-121" && f.r === "N460DF" && f.sil === "C130")).toBe(true);
    expect(F.some((f) => f.id === "A-310" && f.r === "N429DF" && f.sil === "OV10")).toBe(true);
    expect(F.some((f) => f.id === "CI-641" && f.r === "N461DF" && f.sil === "BE20")).toBe(true);
  });

  it("keeps COS as a VLAT / hot-load / fuel-and-load base", () => {
    const cos = B.find((b) => b.c === "COS");
    expect(cos).toMatchObject({ n: "Colorado Springs", v: true, l: true, m: true, hl: true, fl: true });
  });

  it("uses 2026 daily-report MAP dates and flags closed bases", () => {
    const cos = B.find((b) => b.c === "COS")!;
    const fhu = B.find((b) => b.c === "FHU")!;
    const ptv = B.find((b) => b.c === "PTV")!;
    const sep20 = new Date("2026-09-20T18:00:00Z");
    expect(mapDatesLabel(cos, sep20, "America/Denver")).toBe("Jan 12 – Oct 15, 2026");
    expect(onMap(cos, sep20, "America/Denver")).toBe(true);
    expect(mapClosedNote(cos, sep20, "America/Denver")).toBeNull();
    expect(onMap(fhu, sep20, "America/Phoenix")).toBe(false);
    expect(mapClosedNote(fhu, sep20, "America/Phoenix")).toMatch(/MAP ended Jul 21, 2026/);
    expect(onMap(ptv, sep20, "America/Los_Angeles")).toBe(true);
    expect(mapDatesLabel(ptv, sep20, "America/Los_Angeles")).toBe("Jan 1 – Dec 31, 2026");
    const mcc = B.find((b) => b.c === "MCC")!;
    expect(mcc.n).toBe("McClellan");
    expect(mcc.mp).toBeUndefined();
    expect(onMap(mcc, sep20, "America/Los_Angeles")).toBeNull();
    expect(baseHouseColor(true)).toBe("#2E7D4F");
    expect(baseHouseColor(false)).toBe("#C4281C");
    expect(baseHouseColor(null)).toBe("#8A8478");
  });

  it("puts 2026 MAP dates and days off on airtankers from the daily report", () => {
    const t102 = F.find((f) => f.id === "T-102")!;
    const t103 = F.find((f) => f.id === "T-103")!;
    const t133 = F.find((f) => f.id === "T-133")!;
    const t138 = F.find((f) => f.id === "T-138")!;
    const t01 = F.find((f) => f.id === "T-01")!;
    const t03 = F.find((f) => f.id === "T-03")!;
    const s261 = F.find((f) => f.id === "S-261")!;
    const sep20 = new Date("2026-09-20T18:00:00Z");
    const jan10 = new Date("2026-01-10T18:00:00Z");
    expect(mapDatesLabel(t102, sep20, "America/Chicago")).toBe("Jan 19 – Oct 18, 2026");
    expect(daysOffLabel(t102, sep20, "America/Chicago")).toBe("Wednesday");
    expect(weekdaysIn(t102.do ?? [])).toEqual([3]);
    expect(daysOffFromWeekdays([3], [["2026-01-07", "2026-01-20"]])).toEqual(["2026-01-07", "2026-01-14"]);
    expect(daysOffFromWeekdays([], [["2026-01-07", "2026-01-20"]])).toEqual([]);
    expect(isDayOff(t102, sep20, "America/Chicago")).toBe(false);
    expect(tankerMapNote(t102, sep20, "America/Chicago")).toBeNull();
    expect(onMap(t102, jan10, "America/Chicago")).toBe(false);
    expect(tankerMapNote(t102, jan10, "America/Chicago")).toMatch(/MAP starts Jan 19, 2026/);
    expect(isDayOff(t103, sep20, "America/Denver")).toBe(true);
    expect(tankerMapNote(t103, sep20, "America/Denver")).toBe("Day off today.");
    expect(mapDatesLabel(t133, sep20, "America/Denver")).toBe("Apr 24 – Oct 12, 2026");
    expect(daysOffLabel(t133, sep20, "America/Denver")).toBe("Friday");
    expect(daysOffLabel(t138, sep20, "America/Denver")).toBe("no days off listed");
    expect(daysOffLabel(t01, sep20, "America/Denver")).toBe("Tuesday, Monday");
    expect(t03.mp).toBeUndefined();
    expect(mapDatesLabel(t03, sep20, "America/Denver")).toBeNull();
    expect(mapDatesLabel(s261, sep20, "America/Los_Angeles")).toBe("Feb 20 – Dec 13, 2026");
    expect(daysOffLabel(s261, sep20, "America/Los_Angeles")).toBe("no days off listed");
    expect(daysOffLabel({ do: ["2026-04-28", "2026-05-11", "2026-05-18", "2026-05-25", "2026-06-01"] }, sep20, "America/Denver")).toBe(
      "Tuesday, Monday",
    );
    const withMap = F.filter((f) => f.mp);
    expect(withMap.length).toBe(34);
    expect(withMap.every((f) => f.k === "lat" || f.k === "vlat" || f.k === "scooper")).toBe(true);
  });

  it("maps every LAT/VLAT tail to an ETE model", () => {
    for (const f of F.filter((t) => t.k === "lat" || t.k === "vlat")) {
      expect(eteModelFor(f.t), f.id + " " + f.t).toBeTruthy();
    }
  });
});

describe("geometry", () => {
  it("returns ~0 NM for the same point", () => {
    expect(distNM(38.8133, -104.7117, 38.8133, -104.7117)).toBeCloseTo(0, 6);
  });

  it("ranks COS as DTF #1 from a fire just west of the Springs", () => {
    const fire: [number, number] = [38.8394, -105.043];
    const ranked = B.map((b) => ({ b, d: distNM(fire[0], fire[1], b.la, b.lo) })).sort((a, c) => a.d - c.d);
    expect(ranked[0].b.c).toBe("COS");
    expect(ranked[0].d).toBeGreaterThan(10);
    expect(ranked[0].d).toBeLessThan(20);
  });

  it("computes northbound bearing along a meridian", () => {
    expect(brg(38, -105, 39, -105)).toBeCloseTo(0, 0);
  });

  it("reports the azimuth from the base to the fire, not fire to base", () => {
    const fire: [number, number] = [38.8394, -105.043];
    const cos = B.find((b) => b.c === "COS")!;
    const toFire = brg(cos.la, cos.lo, fire[0], fire[1]);
    const fromFire = brg(fire[0], fire[1], cos.la, cos.lo);
    expect(toFire).toBeGreaterThan(250);
    expect(toFire).toBeLessThan(290);
    expect(angDiff(toFire, fromFire)).toBeGreaterThan(175);
  });

  it("wraps angular difference across 360", () => {
    expect(angDiff(350, 10)).toBeCloseTo(20, 5);
  });

  it("finds nearest base to a known field", () => {
    const n = nearest(38.8133, -104.7117, B, (b) => b.la, (b) => b.lo);
    expect(n?.item.c).toBe("COS");
    expect(n?.d).toBeLessThan(1);
  });
});

describe("parsePos", () => {
  it("accepts decimal degrees with a minus sign", () => {
    expect(parsePos("38.8394, -105.0430")).toEqual([38.8394, -105.043]);
  });

  it("implies west longitude when the minus sign is omitted", () => {
    expect(parsePos("38.8394, 105.0430")).toEqual([38.8394, -105.043]);
  });

  it("honors N/W suffixes", () => {
    expect(parsePos("38.8394N 105.0430W")).toEqual([38.8394, -105.043]);
  });

  it("rejects coordinates outside the CONUS/AK working box", () => {
    expect(parsePos("51.5, 0.1")).toBeNull();
    expect(parsePos("not a coord")).toBeNull();
  });
});

describe("Alaska daylight rule box", () => {
  it("treats Fairbanks as Alaska", () => {
    expect(inAlaskaCoords(64.8, -147.8)).toBe("yes");
  });
  it("treats Colorado Springs as not Alaska", () => {
    expect(inAlaskaCoords(38.8, -104.7)).toBe("no");
  });
});

describe("ETE", () => {
  it("adds the 10-minute allowance", () => {
    // 340 kt for 170 NM is 30 min, plus 10
    expect(eteMinutes(170, 340)).toBeCloseTo(40, 5);
  });
  it("formats hours and minutes", () => {
    expect(fmtETE(40)).toBe("40 min");
    expect(fmtETE(75)).toBe("1 h 15 m");
  });
});

describe("position age", () => {
  it("formats seconds, minutes, then hours", () => {
    expect(fmtAge(45)).toBe("45 s");
    expect(fmtAge(366)).toBe("6 min");
    expect(fmtAge(6.1 * 3600)).toBe("6.1 h");
  });

  it("ages a lost signal from the last sample without compounding per poll", () => {
    const received = 1_000_000;
    const sample = { age: 5, ts: received };
    // ~6.1 minutes later, still holding the same sample (as when a hex is missing from a poll)
    expect(positionAgeSec(sample, received + 6.1 * 60 * 1000)).toBeCloseTo(5 + 6.1 * 60, 5);
    expect(fmtAge(positionAgeSec(sample, received + 6.1 * 60 * 1000))).toBe("6 min");
    // Re-reading on later polls must not add (now-ts) into sample.age
    const later = received + 12 * 60 * 1000;
    expect(fmtAge(positionAgeSec(sample, later))).toBe("12 min");
  });
});

describe("terminator overlay", () => {
  it("puts the June solstice terminator near the polar circles", () => {
    const when = new Date(Date.UTC(2026, 5, 21, 12, 0, 0));
    const sun = subsolarPoint(when);
    expect(sun.lat).toBeGreaterThan(20);
    const noonLat = terminatorLatAt(sun.lon, sun);
    expect(noonLat).toBeLessThan(-60);
    const b = terminatorBands(when, 2);
    const line = (b.sunsetLine.geometry as GeoJSON.MultiLineString).coordinates[0];
    expect(line.length).toBeGreaterThan(50);
    expect((b.afterSunset.geometry as GeoJSON.MultiPolygon).coordinates[0][0].length).toBeGreaterThan(line.length);
  });

  it("offsets pumpkin from sunset by about 7.5° of solar longitude", () => {
    const when = new Date(Date.UTC(2026, 8, 16, 18, 0, 0));
    const pumpkinWhen = new Date(when.getTime() - 30 * 60000);
    const sunNow = subsolarPoint(when);
    const sunPumpkin = subsolarPoint(pumpkinWhen);
    let dLon = sunNow.lon - sunPumpkin.lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    // 30 minutes ≈ 7.5° of Earth rotation; pumpkin uses now−30m.
    expect(Math.abs(dLon)).toBeGreaterThan(5);
    expect(Math.abs(dLon)).toBeLessThan(12);
    const bands = terminatorBands(when, 5);
    const sunset = bands.sunsetLine.geometry as GeoJSON.MultiLineString;
    const pumpkin = bands.pumpkinLine.geometry as GeoJSON.MultiLineString;
    expect(sunset.coordinates.length).toBe(pumpkin.coordinates.length);
    expect(bands.afterSunset.geometry.type).toBe("MultiPolygon");
    expect(bands.afterPumpkin.geometry.type).toBe("MultiPolygon");
  });
});

describe("us timezones overlay data", () => {
  it("covers CONUS, Alaska, Hawaii, and Arizona", () => {
    const feats = (usTimezones as GeoJSON.FeatureCollection).features;
    const abbrs = new Set(feats.map((f) => String((f.properties as { abbr?: string }).abbr || "")));
    for (const a of ["ET", "CT", "MT", "PT", "AZ", "AKT", "HT"]) expect(abbrs.has(a)).toBe(true);
    expect(feats.every((f) => f.geometry && (f.geometry.type === "MultiPolygon" || f.geometry.type === "Polygon"))).toBe(true);
  });
});

describe("solar", () => {
  it("returns sunrise before sunset at COS in mid-September", () => {
    const sun = solarTimes(38.8133, -104.7117, new Date(Date.UTC(2026, 8, 15, 18, 0, 0)), "America/Denver");
    expect(sun.sunrise).toBeInstanceOf(Date);
    expect(sun.sunset).toBeInstanceOf(Date);
    expect(sun.sunrise!.getTime()).toBeLessThan(sun.sunset!.getTime());
    expect(sun.pumpkin!.getTime() - sun.sunset!.getTime()).toBe(30 * 60000);
    expect(sun.arrivalCutoff!.getTime()).toBe(sun.sunset!.getTime() - 30 * 60000);
  });

  it("prints COS sunset in Mountain time even when the runtime is UTC", () => {
    const sun = solarTimes(38.8133, -104.7117, new Date("2026-09-16T18:00:00Z"), "America/Denver");
    expect(fmtClock(sun.sunset, "America/Denver")).toMatch(/^[67]:\d{2} PM$/);
  });

  it("treats a 12-min ETE at 7:51 PM MDT as after pumpkin, not before sunrise", () => {
    // 01:51 UTC Sep 17 = 7:51 PM MDT Sep 16. COS sunset is ~7:06 PM MDT.
    const when = new Date("2026-09-17T01:51:00Z");
    const sun = solarTimes(38.8133, -104.7117, when, "America/Denver");
    const dayEnd = new Date(sun.sunset!.getTime() + 30 * 60000);
    const arr = new Date(when.getTime() + 12 * 60000);
    expect(arr.getTime()).toBeGreaterThan(dayEnd.getTime());
    expect(fmtClock(sun.sunset, "America/Denver", true)).toMatch(/PM M[DS]T/);
  });
});

describe("base timezones", () => {
  it("has an IANA zone for every ATBD base", () => {
    const missing = B.filter((b) => !BASE_TZ[b.c]).map((b) => b.c);
    const extra = Object.keys(BASE_TZ).filter((c) => !B.some((b) => b.c === c));
    expect(missing).toEqual([]);
    expect(extra).toEqual([]);
  });

  it("uses Phoenix (no DST) at Gateway and Denver at COS", () => {
    expect(tzFor(33.3, -111.66, "IWA")).toBe("America/Phoenix");
    expect(tzFor(38.81, -104.71, "COS")).toBe("America/Denver");
    expect(tzFor(64.8, -147.8, "FAI")).toBe("America/Anchorage");
  });
});

describe("share + briefing", () => {
  it("round-trips query state", () => {
    const q = shareQuery({
      mode: "finder",
      fire: [38.8394, -105.043],
      fireName: "Hayden Pass",
      cls: "V",
      reqHL: true,
      reqFL: false,
      reqM: false,
    });
    const parsed = parseShareQuery(q);
    expect(parsed.mode).toBe("finder");
    expect(parsed.cls).toBe("V");
    expect(parsed.reqHL).toBe(true);
    expect(parsed.fireName).toBe("Hayden Pass");
    expect(parsed.fire![0]).toBeCloseTo(38.8394, 4);
    expect(parsed.fire![1]).toBeCloseTo(-105.043, 4);
  });

  it("round-trips fleet type filter and a custom watchlist", () => {
    const q = shareQuery({
      mode: "fleet",
      fire: null,
      fireName: null,
      cls: "L",
      reqHL: false,
      reqFL: false,
      reqM: false,
      fleetFilter: "custom",
      customIds: ["T-910", "S-261", "AA402", "L-12"],
    });
    const parsed = parseShareQuery(q);
    expect(parsed.mode).toBe("fleet");
    expect(parsed.fleetFilter).toBe("custom");
    expect(parsed.customIds).toEqual(["T-910", "S-261", "AA402", "L-12"]);
    expect(parseFilter("scooper")).toBe("scooper");
    expect(parseIds("T-01,T-01, S-261")).toEqual(["T-01", "S-261"]);
  });

  it("writes a radio/chat ranking that names the closest base first", () => {
    const fire: [number, number] = [38.8394, -105.043];
    const results = B.map((b) => ({
      b,
      d: distNM(fire[0], fire[1], b.la, b.lo),
      br: brg(b.la, b.lo, fire[0], fire[1]),
    })).sort((a, c) => a.d - c.d);
    const text = rankingBriefing({
      fire,
      fireName: "Hayden Pass",
      cls: "L",
      reqHL: false,
      reqFL: false,
      reqM: false,
      results,
      generatedAt: new Date("2026-09-17T12:00:00Z"),
    });
    expect(text).toContain("Hayden Pass fire");
    expect(text).toMatch(/1\.\s+COS\s+Colorado Springs/);
    expect(text).toContain("MAP Jan 12 – Oct 15, 2026");
    expect(text).toContain("Not for navigation");
  });
});

describe("roster editor", () => {
  it("rejects a duplicate tanker and accepts a new one", () => {
    const ship = blankTail();
    ship.id = "T-900";
    ship.h = "abc123";
    ship.g = 3000;
    ship.k = "lat";
    expect(tailError(ship, [{ ...ship }])).toMatch(/already/);
    expect(tailError(ship, [])).toBeNull();
    expect(tailError({ ...ship, h: "zz" }, [])).toMatch(/hex/);
  });

  it("rejects a base outside the roster and finds Chandler by code", () => {
    const base = blankBase();
    base.n = "Chandler";
    base.c = "chd";
    base.la = 33.27;
    base.lo = -111.81;
    expect(baseError(base, [])).toBeNull();
    expect(westLon(111.81)).toBe(-111.81);
    expect(westLon(-111.81)).toBe(-111.81);
    const unnamed = blankBase();
    unnamed.n = "Test";
    unnamed.c = "TST";
    expect(baseError(unnamed, [])).toMatch(/latitude/);
    expect(baseError({ ...base, c: "CHD" }, [{ ...base, c: "CHD" }])).toMatch(/already/);
    expect(matchBase("chd", { ...base, c: "CHD" })).toBe(true);
    expect(matchTail("900", { ...blankTail(), id: "T-900" })).toBe(true);
    expect(parseRoster('{"bases":[],"fleet":[]}')?.fleet).toEqual([]);
    expect(parseRoster("nope")).toBeNull();
    const saved = { ...blankTail(), id: "K-5", r: "N618", t: "Leadplane", k: "lead" as const };
    const bundled = { ...saved, t: "Beechcraft King Air B200", sil: "BE20" };
    expect(mergeBundledShapes([saved], [bundled])[0]).toMatchObject({ t: "Beechcraft King Air B200", sil: "BE20" });
    expect(mergeBundledShapes([{ ...saved, r: "N999" }], [bundled])[0].t).toBe("Leadplane");
    expect(mergeBundledShapes([{ ...saved, t: "OV-10 Bronco", sil: "OV10" }], [bundled])[0]).toMatchObject({ t: "OV-10 Bronco", sil: "OV10" });
  });
});

describe("lead / ASM requirement", () => {
  const lat = { ...blankTail(), id: "T-01", k: "lat" as const };
  const vlat = { ...blankTail(), id: "T-910", k: "vlat" as const, v: true };
  const maffs = { ...blankTail(), id: "T-40", k: "lat" as const, mf: true, nia: true };

  it("requires a lead for VLAT and MAFFS with no toggle, and for Non-IA only when AKTP is off", () => {
    expect(leadNeed(lat)).toBeNull();
    expect(leadNeed({ ...lat, nia: true })).toBe("nia");
    expect(leadNeed({ ...lat, nia: true, aktp: true })).toBeNull();
    expect(aktpClears({ ...lat, nia: true, aktp: true })).toBe(true);
    expect(leadNeed(vlat)).toBe("vlat");
    expect(leadNeed({ ...vlat, aktp: true, nia: true })).toBe("vlat");
    expect(aktpClears({ ...vlat, nia: true, aktp: true })).toBe(false);
    expect(leadNeed(maffs)).toBe("maffs");
    expect(aktpClears(maffs)).toBe(false);
  });

  it("ranks the two closest leads by ETA and leaves a ship with no speed unranked", () => {
    const fire: [number, number] = [40, -105];
    const leads: LeadFix[] = [
      { id: "L-1", base: "BIL", lat: 40.2, lon: -105.2, spd: 200, launchMin: 0, airborne: true },
      { id: "L-2", base: "COS", lat: 39, lon: -104, spd: 180, launchMin: 10, airborne: false },
      { id: "L-3", base: "DEN", lat: 39.8, lon: -104.9, spd: null, launchMin: 0, airborne: true },
      { id: "AA1", base: "BIL", lat: 40.01, lon: -105.01, spd: 300, launchMin: 0, airborne: true },
    ];
    const onlyLeads = leads.filter((f) => f.id !== "AA1");
    const { ranked, noSpeed } = rankLeadAsm(onlyLeads, fire[0], fire[1]);
    expect(ranked.map((r) => r.fix.id)).toEqual(["L-1", "L-2"]);
    expect(noSpeed.map((r) => r.fix.id)).toEqual(["L-3"]);
    expect(leadEtaMin(100, leads[0])).toBeCloseTo(30, 5);
    expect(leadEtaMin(100, { ...leads[1], airborne: false, launchMin: 12 })).toBeCloseTo(100 / 180 * 60 + 12, 5);
    expect(leadEtaMin(100, { ...leads[1], airborne: true, launchMin: 12 })).toBeCloseTo(100 / 180 * 60, 5);
    expect(leadEtaMin(100, { ...leads[1], airborne: false, launchMin: null })).toBeNull();
    expect(fmtHM(12)).toBe("0:12");
    expect(fmtHM(72)).toBe("1:12");
    expect(ranked[0].eta < ranked[1].eta).toBe(true);
    expect(ranked[0].eta < 10).toBe(true);
  });
});

describe("sunset aerial supervision", () => {
  const aa = { ...blankTail(), id: "AA101", k: "aa" as const, t: "Air Attack" };
  const lead = { ...blankTail(), id: "L-1", k: "lead" as const, t: "Leadplane", q: { lead: true } };
  const asm = { ...blankTail(), id: "A-2", k: "lead" as const, t: "Leadplane", q: { asm: true }, onboard: { aits: "Z" } };
  const hlco = { ...blankTail(), id: "H-3", k: "aa" as const, t: "HLCO" };
  const lat = { ...blankTail(), id: "T-101", k: "lat" as const, t: "MD-87" };

  it("counts Air Attack, Lead, ASM, and HLCO, and not a tanker", () => {
    expect(supervisionKind(aa)).toBe("Air Attack");
    expect(supervisionKind(lead)).toBe("Lead");
    expect(supervisionKind(asm)).toBe("ASM");
    expect(supervisionKind(hlco)).toBe("HLCO");
    expect(supervisionKind({ ...aa, role: "hlco" })).toBe("HLCO");
    expect(supervisionKind(lat)).toBeNull();
  });

  it("lists the two soonest platforms and an ETE only when a speed is known", () => {
    const fire: [number, number] = [40, -105];
    const fixes: SupFix[] = [
      { id: "FAR", kind: "Lead", where: "At Billings (BIL)", lat: 45, lon: -108, spd: 200, gs: null, airborne: false, launchMin: 0 },
      { id: "AA101", kind: "Air Attack", where: "Airborne", lat: 40.2, lon: -105.2, spd: null, gs: 120, airborne: true, launchMin: 0 },
      { id: "L-1", kind: "Lead", where: "At Colorado Springs (COS)", lat: 39.5, lon: -104.5, spd: null, gs: null, airborne: false, launchMin: 0 },
      { id: "H-3", kind: "HLCO", where: "On the ground at CHD", lat: 40.05, lon: -105.05, spd: 90, gs: 20, airborne: false, launchMin: 5 },
    ];
    const closest = closestSupervision(fixes, fire[0], fire[1]);
    expect(closest.map((r) => r.fix.id)).toEqual(["H-3", "AA101"]);
    expect(closest[0].eta!).toBeLessThan(closest[1].eta!);
    expect(closest[0].eta).toBeCloseTo((closest[0].dist / 90) * 60 + 5, 5);
    expect(closest[1].eta).toBeCloseTo((closest[1].dist / 120) * 60, 5);
    expect(supervisionEtaMin(60, { spd: null, gs: 40, airborne: true, launchMin: 0 })).toBeNull();
    expect(supervisionEtaMin(60, { spd: 180, gs: 40, airborne: false, launchMin: 10 })).toBeCloseTo(30, 5);
    expect(SUNSET_SUPERVISION_MSG).toBe("Aerial supervision needs to be on scene when drop is made.");
  });

  it("flags an arrival from 30 minutes before sunset through pumpkin", () => {
    const sunset = new Date("2026-09-26T00:45:00Z");
    const pumpkin = new Date(sunset.getTime() + 30 * 60000);
    expect(arrivesInSunsetSupervision(new Date(sunset.getTime() - 30 * 60000), sunset, pumpkin)).toBe(true);
    expect(arrivesInSunsetSupervision(sunset, sunset, pumpkin)).toBe(true);
    expect(arrivesInSunsetSupervision(pumpkin, sunset, pumpkin)).toBe(true);
    expect(arrivesInSunsetSupervision(new Date(sunset.getTime() - 31 * 60000), sunset, pumpkin)).toBe(false);
    expect(arrivesInSunsetSupervision(new Date(pumpkin.getTime() + 60000), sunset, pumpkin)).toBe(false);
    expect(arrivesInSunsetSupervision(sunset, null, pumpkin)).toBe(false);
  });
});

describe("airport on the ground", () => {
  it("names Chandler when a ship is on the ground there, not the nearest tanker base", () => {
    expect(airportAt(33.2691, -111.811, 3)).toBe("CHD");
    const iwa = B.find((b) => b.c === "IWA");
    expect(iwa).toBeTruthy();
    expect(distNM(33.2691, -111.811, iwa!.la, iwa!.lo)).toBeGreaterThan(3);
  });
});

describe("tactical report", () => {
  const bases: TacBaseRow[] = [
    { code: "COS", name: "Colorado Springs", gacc: "RMCC", status: "open", map: "Jan 12 – Oct 15, 2026" },
    { code: "BIL", name: "Billings", gacc: "NRCC", status: "closed", map: "May 1 – Aug 31, 2026" },
    { code: "DEN", name: "Denver", gacc: "RMCC", status: null, map: null },
  ];
  const ships: TacShip[] = [
    {
      id: "T-101",
      reg: "N612AX",
      type: "DC-10-30",
      daysOff: false,
      duty: "On MAP",
      where: "At Colorado Springs",
      atBase: "COS",
      near: "COS",
      area: "RMCC",
      kind: "base",
      fleet: "vlat",
    },
    {
      id: "T-910",
      reg: "N17085",
      type: "C-130",
      daysOff: true,
      duty: "Day off",
      where: "At Colorado Springs",
      atBase: "COS",
      near: "COS",
      area: "RMCC",
      kind: "base",
      fleet: "lat",
    },
    {
      id: "T-01",
      reg: "N473NA",
      type: "BAe 146-200",
      daysOff: false,
      duty: "On MAP",
      where: "Airborne · nearest BIL 40 NM",
      atBase: null,
      near: "BIL",
      area: "NRCC",
      kind: "air",
      fleet: "lat",
    },
    {
      id: "T-40",
      reg: "N470NA",
      type: "BAe 146-200",
      daysOff: true,
      duty: "Day off",
      where: "No signal",
      atBase: null,
      near: null,
      area: null,
      kind: "nosig",
      fleet: "lat",
    },
  ];

  it("knows a geographic area for every base", () => {
    expect(unknownGaccs(B)).toEqual([]);
  });

  it("puts open bases, ramp aircraft, and days off on a regional report", () => {
    const report = buildTacReport("RMCC", bases, ships);
    expect(report.scopeLabel).toBe("Rocky Mountain (RMCC)");
    expect(report.openCount).toBe(1);
    expect(report.closedCount).toBe(0);
    expect(report.unmarkedCount).toBe(1);
    expect(report.notLoadedCount).toBe(0);
    expect(report.groups.map((g) => g.gacc)).toEqual(["RMCC"]);
    expect(report.groups[0].bases.map((row) => row.base.code)).toEqual(["COS", "DEN"]);
    expect(report.groups[0].aircraft).toBe(2);
    expect(report.groups[0].loose).toEqual([]);
    const cos = report.groups[0].bases.find((row) => row.base.code === "COS");
    expect(cos?.ships.map((s) => s.id)).toEqual(["T-101", "T-910"]);
    expect(typeCountText(cos?.ships ?? [])).toBe("1 VLAT · 1 LAT · 0 SEAT · 0 Scooper · 0 Air Attack · 0 Lead/ASM · 0 Recon");
    expect(report.offRamp.map((s) => s.id)).toEqual([]);
    expect(report.unassigned).toEqual([]);
    expect(report.daysOffCount).toBe(1);
    const text = formatTacReport(report, new Date("2026-09-23T16:00:00Z"), "4:00 PM");
    expect(text).toContain("TANKER TV TACTICAL REPORT — ROCKY MOUNTAIN (RMCC)");
    expect(text).toContain("Colorado Springs\tCOS\tJan 12 – Oct 15, 2026\tOPEN\t1 VLAT · 1 LAT · 0 SEAT · 0 Scooper · 0 Air Attack · 0 Lead/ASM · 0 Recon");
    expect(text).toContain("\tT-101\tOn MAP");
    expect(text).toContain("\tT-910\tDay off");
    expect(text).toContain("Bases open 1 · closed 0 · not loaded 0 · no MAP 1");
    expect(text).toContain("Denver\tDEN\t\tNO MAP\t0 VLAT · 0 LAT · 0 SEAT · 0 Scooper · 0 Air Attack · 0 Lead/ASM · 0 Recon");
    expect(text).not.toContain("Billings");
    expect(text).not.toContain("T-01");
    expect(text).not.toContain("T-40");
  });

  it("rolls every region into the national report and keeps off-ramp ships", () => {
    const report = buildTacReport("national", bases, ships);
    expect(report.groups.map((g) => g.gacc)).toEqual(["RMCC", "NRCC"]);
    expect(report.groups[0].aircraft).toBe(2);
    expect(report.groups[1].aircraft).toBe(1);
    expect(report.groups[1].loose.map((s) => s.id)).toEqual(["T-01"]);
    expect(report.shipCount).toBe(4);
    expect(report.daysOffCount).toBe(2);
    expect(report.offRamp.map((s) => s.id)).toEqual(["T-01", "T-40"]);
    expect(report.unassigned.map((s) => s.id)).toEqual(["T-40"]);
    const text = formatTacReport(report, new Date("2026-09-23T16:00:00Z"), null);
    expect(text).toContain("TANKER TV TACTICAL REPORT — NATIONAL");
    expect(text.indexOf("Rocky Mountain — 2 aircraft")).toBeLessThan(text.indexOf("Northern Rockies — 1 aircraft"));
    expect(text).toContain("Billings\tBIL\tMay 1 – Aug 31, 2026\tCLOSED\t0 VLAT · 0 LAT · 0 SEAT · 0 Scooper · 0 Air Attack · 0 Lead/ASM · 0 Recon");
    expect(text).toContain("Not at a base");
    expect(text).toContain("\tT-01\tBIL");
    expect(text).toContain("Not in a region");
    expect(text).toContain("\tT-40\t\tDay off");
    expect(text).toContain("no ADS-B snapshot yet");
  });

  it("round-trips a regional tac report link", () => {
    const q = shareQuery({
      mode: "tac",
      fire: null,
      fireName: null,
      cls: "L",
      reqHL: false,
      reqFL: false,
      reqM: false,
      gacc: "RMCC",
    });
    expect(q).toContain("mode=tac");
    expect(q).toContain("gacc=RMCC");
    const parsed = parseShareQuery(q);
    expect(parsed.mode).toBe("tac");
    expect(parsed.gacc).toBe("RMCC");
    expect(parseShareQuery("mode=tac").gacc).toBeNull();
    expect(parseShareQuery("mode=tac&gacc=NOPE").gacc).toBeNull();
    expect(parseShareQuery("mode=fleet").mode).toBe("fleet");
  });
});

describe("clock zone labels", () => {
  it("appends the timezone abbreviation only when withZone is set", () => {
    const d = new Date("2026-09-16T22:00:00Z");
    expect(fmtClock(d, "America/Denver")).toBe("4:00 PM");
    expect(fmtClock(d, "America/Denver", true)).toBe("4:00 PM MDT");
    expect(fmtClock(d, "America/Los_Angeles", true)).toBe("3:00 PM PDT");
  });

  it("renders a cross-timezone leg with each end shown in its own zone", () => {
    const depart = new Date("2026-07-15T23:00:00Z");
    const arrive = new Date(depart.getTime() + 120 * 60000);
    const dep = fmtClock(depart, "America/Los_Angeles", true);
    const arr = fmtClock(arrive, "America/Denver", true);
    expect(dep).toBe("4:00 PM PDT");
    expect(arr).toBe("7:00 PM MDT");
    expect(fmtClock(arrive, "America/Los_Angeles", true)).toBe("6:00 PM PDT");
    expect(dep).not.toEqual(arr);
  });
});

describe("esc", () => {
  it("neutralizes HTML in incident names", () => {
    expect(esc('<img src=x onerror=alert(1)>')).toBe("&lt;img src=x onerror=alert(1)&gt;");
  });
});

describe("aircraft silhouettes", () => {
  it("maps every roster type to its planform", () => {
    const expectKey: Record<string, string> = {
      "DC-10-30": "DC10",
      "MD-87": "MD87",
      "BAe 146-200": "B46X",
      "Avro RJ85": "B46X",
      "B737-300": "B73C",
      "C-130H": "C130",
      "C-130Q": "C130",
      "DHC-8-400": "DH8D",
      "CL-415": "CL2T",
      "CL-415EAF": "CL2T",
      "Twin Commander 690": "AC90",
      "Pilatus PC-12": "PC12",
      "Pilatus PC-6": "PC12",
      "Pilatus PC-24": "PC12",
      Leadplane: "GENERIC",
      "Air Attack": "GENERIC",
    };
    for (const [type, key] of Object.entries(expectKey)) expect(keyFor(type)).toBe(key);
    expect(keyFor("King Air B200GT")).toBe("BE20");
    expect(keyFor("C560")).toBe("C550");
    expect(keyFor("PC12")).toBe("PC12");
    expect(keyFor("PC6T")).toBe("PC12");
    expect(keyFor("PC24")).toBe("PC12");
    expect(keyFor("A200CT")).toBe("BE20");
    expect(keyFor("McDonnell Douglas DC-9 87")).toBe("MD87");
    expect(keyFor("DC-9-87")).toBe("MD87");
    expect(keyFor("LOCKHEED EC130Q")).toBe("C130");
    expect(keyFor("MARSH AVIATION S-2F3AT")).toBe("S2T");
    expect(keyFor("AT-802 Fire Boss")).toBe("AT8F");
    expect(keyFor("AT8T", { floats: true })).toBe("AT8F");
    expect(keyFor("")).toBe("GENERIC");
    const noNumber = ["A-4", "A-5", "AA305", "AA515", "C-6", "K-6", "L-43", "L-50", "L-55", "L-70", "L-71", "L-73", "L-75", "L-76", "L-77", "L-78", "L-79"];
    const open = F.filter((f) => shapeKey(f.t, "", f.sil) === "GENERIC").map((f) => f.id);
    expect(open.sort()).toEqual(noNumber);
    expect(F.find((f) => f.id === "K-5")?.sil).toBe("BE20");
    expect(F.find((f) => f.id === "AA201")?.sil).toBe("C550");
    expect(F.find((f) => f.id === "K-7")?.sil).toBe("BE20");
    expect(F.find((f) => f.id === "AA101")?.sil).toBe("C550");
    expect(F.find((f) => f.id === "AA-1VS")?.sil).toBe("PC12");
    expect(F.find((f) => f.id === "T-161")?.sil).toBe("B46X");
    expect(F.find((f) => f.id === "T-01")?.t).toBe("BAe 146-200");
    expect(F.find((f) => f.id === "C-6")?.sil).toBeUndefined();
  });

  it("uses the transponder type when the roster type is a role", () => {
    expect(shapeKey("Leadplane", "BE20")).toBe("BE20");
    expect(shapeKey("Air Attack", "AC90")).toBe("AC90");
    expect(shapeKey("BAe 146-200", "BE20")).toBe("B46X");
    expect(shapeKey("Leadplane", "")).toBe("GENERIC");
    expect(shapeKey("Leadplane", "ZZZZ")).toBe("GENERIC");
  });

  it("lets a picked silhouette win", () => {
    expect(shapeKey("Air Attack", "BE20", "C550")).toBe("C550");
    expect(shapeKey("BAe 146-200", "BE20", "GENERIC")).toBe("GENERIC");
    expect(shapeKey("BAe 146-200", "BE20", "")).toBe("B46X");
    expect(shapeKey("Leadplane", "BE20")).toBe("BE20");
  });

  it("maps a registry record to make, model, and silhouette", () => {
    expect(registryFill({ manufacturer: "Cessna", model: "Citation II", icao: "C550", hex: "A70712" })).toEqual({
      label: "Cessna Citation II",
      sil: "C550",
      hex: "a70712",
      spd: 370,
    });
    expect(registryFill({ manufacturer: "Cessna", model: "Citation II", icao: "ZZZZ", hex: "A70712" }).sil).toBe("C550");
    expect(registryFill({ manufacturer: "Widgets", model: "Mark 9", icao: "ZZZZ", hex: "nope" })).toEqual({
      label: "Widgets Mark 9",
      sil: "",
      hex: "",
      spd: null,
    });
    expect(registryFill({ manufacturer: "Cessna", model: "Cessna Citation II", icao: "C550", hex: "a70712" }).label).toBe("Cessna Citation II");
    expect(registryFill({ manufacturer: "RAYTHEON AIRCRAFT COMPANY", model: "B200", hex: "A63834" })).toMatchObject({
      label: "Beechcraft King Air B200",
      sil: "BE20",
      hex: "a63834",
    });
    expect(registryFill({ manufacturer: "TEXTRON AVIATION INC", model: "B200GT", hex: "A65843" }).sil).toBe("BE20");
    expect(registryFill({ manufacturer: "CESSNA", model: "550", hex: "A6F5DD" })).toMatchObject({
      label: "Cessna Citation II",
      sil: "C550",
    });
  });

  it("uses a typical cruise for known shapes and nothing for the rest", () => {
    expect(cruiseTas("C550")).toBe(370);
    expect(cruiseTas("BE20")).toBe(284);
    expect(cruiseTas("PC12")).toBe(285);
    expect(cruiseTas("DC10")).toBeNull();
    expect(cruiseTas("")).toBeNull();
    expect(registryFill({ manufacturer: "Beechcraft", model: "King Air 200", icao: "BE20", hex: "a80c75" }).spd).toBe(284);
  });

  it("draws a colored planform with the nose along the heading", () => {
    const mark = svg("DC10", { color: "#DD4A26", heading: 90, size: 36 });
    expect(mark).toContain('fill="#DD4A26"');
    expect(mark).toContain("rotate(90.0)");
    expect(mark).toContain('width="36"');
    expect(mark).toContain('aria-label="McDonnell Douglas DC-10-30"');
    expect(svg("nope")).toContain("Unknown type");
  });
});

describe("suggestions", () => {
  it("requires what is broken and how it was found, or what to add and where", () => {
    expect(suggestError("broken", "", "", "")).toMatch(/what is broken/);
    expect(suggestError("broken", "MCC dot missing", "", "")).toMatch(/how you found it/);
    expect(suggestError("broken", "MCC dot missing", "Tac map, national view", "")).toBeNull();
    expect(suggestError("add", "Show base codes", "", "")).toMatch(/where you expected/);
    expect(suggestError("add", "Show base codes", "", "On the Tac map")).toBeNull();
  });
});

describe("fleet filters", () => {
  it("returns only scoopers, or a custom subset", () => {
    const scoop = filterFleet(F, "scooper", []);
    expect(scoop.length).toBe(7);
    expect(scoop.every((f) => f.k === "scooper")).toBe(true);
    const custom = filterFleet(F, "custom", ["T-910", "S-261", "AA402"]);
    expect(custom.map((f) => f.id).sort()).toEqual(["AA402", "S-261", "T-910"]);
    expect(filterFleet(F, "all", []).length).toBe(F.length);
  });
});

describe("fire lookup", () => {
  const incidents: FireQuery[] = [
    { name: "Hayden Pass", state: "US-CO", irwin: "{3F250A1C-1111-HAYDEN}", category: "WF", code: "N3QR", uid: "2026-COGFX-000111", acres: 1200 },
    { name: "Hayden Pass North", state: "US-CO", irwin: "{AAAA-NORTH}", category: "WF", code: "N3QN", uid: "2026-COGFX-000333", acres: 100 },
    { name: "Little Coop", state: "US-CO", irwin: "{BBBB-COOP}", category: "WF", code: "P1AA", uid: "2026-COGFX-000222", acres: 8000 },
    { name: "Park", state: "US-CA", irwin: "{CCCC-PARKCA}", category: "WF", code: "C1PK", uid: "2026-CABDF-000003", city: "Auberry", acres: 50 },
    { name: "Park", state: "US-NV", irwin: "{DDDD-PARKNV}", category: "WF", code: "N1PK", uid: "2026-NVBDF-000004", acres: 90 },
    { name: "Moapa", state: "US-NV", irwin: "{EEEE-MOAPA}", category: "WF", code: "N9MP", uid: "2026-NVBDF-000005", acres: 400 },
    { name: "Basin", state: "US-CA", irwin: "{FFFF-BASIN}", category: "WF", code: "C9BS", uid: "2026-CABDF-000006", acres: 10 },
    { name: "Spring Pile", state: "US-OR", irwin: "{GGGG-PILE}", category: "RX", code: "R2X1", uid: "2026-ORXXX-000006", acres: 4 },
  ];

  it("returns nothing under 2 characters", () => {
    expect(matchFires(incidents, "").total).toBe(0);
    expect(matchFires(incidents, "r").hits).toEqual([]);
    expect(matchFires(incidents, "  q ").total).toBe(0);
  });

  it("ranks Hayden Pass first", () => {
    expect(matchFires(incidents, "Hayden Pass").hits.map((h) => h.name)).toEqual(["Hayden Pass", "Hayden Pass North"]);
  });

  it("returns Colorado incidents and leaves a Nevada incident out", () => {
    const hits = matchFires(incidents, "colorado").hits;
    expect(hits.every((h) => h.state === "US-CO")).toBe(true);
    expect(hits.map((h) => h.name)).toContain("Hayden Pass");
    expect(hits.map((h) => h.name)).toContain("Little Coop");
    expect(hits.map((h) => h.name)).not.toContain("Moapa");
  });

  it("returns only the California Park for park ca", () => {
    const hits = matchFires(incidents, "park ca").hits;
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ name: "Park", state: "US-CA" });
  });

  it("matches an exact fire code, an IRWIN fragment, and a unit id fragment", () => {
    expect(matchFires(incidents, "N3QR").hits.map((h) => h.name)).toEqual(["Hayden Pass"]);
    expect(matchFires(incidents, "3f250a1c").hits.map((h) => h.name)).toEqual(["Hayden Pass"]);
    expect(matchFires(incidents, "cogfx-000222").hits.map((h) => h.name)).toEqual(["Little Coop"]);
  });

  it("matches a category", () => {
    expect(matchFires(incidents, "rx").hits.map((h) => h.name)).toEqual(["Spring Pile"]);
  });

  it("orders a state-only query by larger acres first", () => {
    expect(matchFires(incidents, "colorado").hits.map((h) => h.name)).toEqual([
      "Little Coop",
      "Hayden Pass",
      "Hayden Pass North",
    ]);
  });
});
