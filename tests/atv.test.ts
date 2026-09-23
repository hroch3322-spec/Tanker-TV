import { describe, expect, it } from "vitest";
import { rankingBriefing, parseShareQuery, shareQuery } from "../src/lib/briefing";
import { buildTacReport, formatTacReport, unknownGaccs, type TacBaseRow, type TacShip } from "../src/lib/tac";
import { eteMinutes, ETE_MODELS } from "../src/lib/ete";
import { angDiff, brg, distNM, inAlaskaCoords, nearest } from "../src/lib/geo";
import { esc } from "../src/lib/html";
import { fmtETE, parsePos } from "../src/lib/parse";
import { selfTest } from "../src/lib/selftest";
import { fmtClock, solarTimes } from "../src/lib/solar";
import { BASE_TZ, tzFor } from "../src/lib/tz";
import bases from "../src/data/bases.json";
import fleet from "../src/data/fleet.json";
import type { Base, Tail } from "../src/types";

const B = bases as Base[];
const F = fleet as Tail[];

describe("data integrity", () => {
  it("passes the locked Jul 2026 baseline", () => {
    expect(selfTest(B, F)).toEqual([]);
  });

  it("keeps COS as a VLAT / hot-load / fuel-and-load base", () => {
    const cos = B.find((b) => b.c === "COS");
    expect(cos).toMatchObject({ n: "Colorado Springs", v: true, l: true, m: true, hl: true, fl: true });
  });

  it("maps every contract tail to an ETE model", () => {
    for (const f of F) {
      expect(ETE_MODELS.some((m) => m.match && m.match.test(f.t)), f.id + " " + f.t).toBe(true);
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

  it("writes a radio/chat ranking that names the closest base first", () => {
    const fire: [number, number] = [38.8394, -105.043];
    const results = B.map((b) => ({
      b,
      d: distNM(fire[0], fire[1], b.la, b.lo),
      br: brg(fire[0], fire[1], b.la, b.lo),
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
    expect(text).toContain("Not for navigation");
  });
});

describe("tactical report", () => {
  const bases: TacBaseRow[] = [
    { code: "COS", name: "Colorado Springs", gacc: "RMCC", status: "open" },
    { code: "BIL", name: "Billings", gacc: "NRCC", status: "closed" },
    { code: "DEN", name: "Denver", gacc: "RMCC", status: null },
  ];
  const ships: TacShip[] = [
    {
      id: "T-101",
      reg: "N612AX",
      type: "DC-10-30",
      daysOff: false,
      where: "At Colorado Springs",
      atBase: "COS",
      area: "RMCC",
      kind: "base",
    },
    {
      id: "T-910",
      reg: "N17085",
      type: "C-130",
      daysOff: true,
      where: "At Colorado Springs",
      atBase: "COS",
      area: "RMCC",
      kind: "base",
    },
    {
      id: "T-01",
      reg: "N473NA",
      type: "BAe 146-200",
      daysOff: false,
      where: "Airborne · nearest BIL 40 NM",
      atBase: null,
      area: "NRCC",
      kind: "air",
    },
    {
      id: "T-40",
      reg: "N470NA",
      type: "BAe 146-200",
      daysOff: true,
      where: "No signal",
      atBase: null,
      area: null,
      kind: "nosig",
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
    expect(report.groups.map((g) => g.gacc)).toEqual(["RMCC"]);
    const cos = report.groups[0].bases.find((row) => row.base.code === "COS");
    expect(cos?.ships.map((s) => s.id)).toEqual(["T-101", "T-910"]);
    expect(report.offRamp.map((s) => s.id)).toEqual([]);
    expect(report.daysOffCount).toBe(1);
    const text = formatTacReport(report, new Date("2026-09-23T16:00:00Z"), "4:00 PM");
    expect(text).toContain("ATV TACTICAL REPORT — ROCKY MOUNTAIN (RMCC)");
    expect(text).toContain("OPEN       COS  Colorado Springs");
    expect(text).toContain("T-101  N612AX   ON DUTY");
    expect(text).toContain("T-910  N17085   DAYS OFF");
    expect(text).toContain("NOT MARKED DEN  Denver");
    expect(text).toContain("(no aircraft on ramp)");
    expect(text).not.toContain("Billings");
    expect(text).not.toContain("T-01");
    expect(text).not.toContain("T-40");
  });

  it("rolls every region into the national report and keeps off-ramp ships", () => {
    const report = buildTacReport("national", bases, ships);
    expect(report.groups.map((g) => g.gacc)).toEqual(["NRCC", "RMCC"]);
    expect(report.shipCount).toBe(4);
    expect(report.daysOffCount).toBe(2);
    expect(report.offRamp.map((s) => s.id)).toEqual(["T-01", "T-40"]);
    const text = formatTacReport(report, new Date("2026-09-23T16:00:00Z"), null);
    expect(text).toContain("ATV TACTICAL REPORT — NATIONAL");
    expect(text).toContain("NORTHERN ROCKIES (NRCC)");
    expect(text).toContain("CLOSED     BIL  Billings");
    expect(text).toContain("NOT ON A RAMP");
    expect(text).toContain("T-01   N473NA   ON DUTY");
    expect(text).toContain("T-40   N470NA   DAYS OFF");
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

describe("esc", () => {
  it("neutralizes HTML in incident names", () => {
    expect(esc('<img src=x onerror=alert(1)>')).toBe("&lt;img src=x onerror=alert(1)>");
  });
});
