import { describe, expect, it } from "vitest";
import basesJson from "../src/data/bases.json";
import type { Base, Tail } from "../src/types";
import { baseCountText, baseTypeTags, destinationBases, eteRefusal, eteRowsFor, finderBases, rankBases } from "../src/lib/baseTypes";
import { importHTML, importPicks, logGroupHTML, settleConflicts, startImport } from "../src/lib/baseImport";
import { ETE_MODELS } from "../src/lib/ete";
import { buildHistoryLegs, legLine } from "../src/lib/historyView";
import { createJettisonView, ddm, jettisonCardHTML, jettisonNote, jettisonPoints, jettisonPopupHTML } from "../src/lib/jettison";
import { lastSeenLabel, usableForMatching, type LastSeenRow } from "../src/lib/lastSeen";
import { aircraftPlace, liveWords } from "../src/lib/place";
import { baseTypes } from "../src/lib/place-rules.mjs";
import { blankBase, blankTail } from "../src/lib/roster";
import { BASE_TEXT_FIELDS, baseError, cleanBase, farJettisonNm, planImport } from "../src/lib/roster-rules.mjs";
import { buildTacReport, formatTacReport, tacLastSeenPlace, type TacShip } from "../src/lib/tac";

const DEG = 180 / Math.PI / 3440.065;
const base = (c: string, extra: Partial<Base> = {}): Base => ({ ...blankBase(), n: "Test " + c, c, g: "RMCC", la: 40, lo: -105, el: 5000, l: false, ...extra });
const ship = (t: string, extra: Partial<Tail> = {}): Tail => ({ ...blankTail(), id: "X-1", t, k: "lat", ...extra });
const md87 = ship("MD-87");
const s2t = ship("Grumman S-2T");
const tankers = [md87, ship("DC-10", { k: "vlat", v: true }), ship("C-130H", { mf: true }), s2t];

describe("which bases take which aircraft", () => {
  const seat = base("ZZS", { s: true });
  const both = base("ZZT", { s: true, s2: true });
  const none = base("ZZN");

  it("never offers a SEAT only or untyped base to a large tanker", () => {
    for (const b of [seat, none]) {
      for (const cls of ["L", "V", "S2"] as const) expect(finderBases([b], { cls })).toEqual([]);
      expect(finderBases([b], { cls: "L", reqM: true })).toEqual([]);
      expect(eteRowsFor(ETE_MODELS, b)).toEqual([]);
      for (const m of ETE_MODELS) expect(eteRefusal(m, b)).not.toBe("");
      for (const t of tankers) expect(destinationBases([b], t)).toEqual([]);
    }
    expect(rankBases([none], [40, -105])).toEqual([]);
    expect(destinationBases([none], ship("King Air", { k: "lead" }))).toEqual([]);
  });

  it("offers an S-2T base to S-2Ts and not to an MD-87", () => {
    expect(destinationBases([both], s2t)).toEqual([both]);
    expect(destinationBases([both], md87)).toEqual([]);
    expect(finderBases([both], { cls: "S2" })).toEqual([both]);
    expect(finderBases([both], { cls: "L" })).toEqual([]);
    expect(eteRowsFor(ETE_MODELS, both).map((m) => m.k)).toEqual(["s2t"]);
    expect(destinationBases([base("ZZL", { l: true })], s2t)).toHaveLength(1);
  });

  it("lists only SEAT bases under SEAT and tags each type", () => {
    const lat = base("ZZL", { l: true });
    expect(finderBases([seat, both, lat], { cls: "S" })).toEqual([seat, both]);
    expect(baseTypes(seat)).toEqual(["SEAT only"]);
    expect(baseTypes(none)).toEqual(["Type not set"]);
    expect(baseTypes(base("ZZX", { v: true, l: true, m: true, s2: true, s: true }))).toEqual(["VLAT", "LAT", "MAFFS", "S-2T", "SEAT"]);
    expect(baseTypeTags(both)).toContain(">S-2T<");
    expect(baseCountText([seat, lat])).toBe("2 bases (1 SEAT only)");
  });

  it("groups SEAT only bases in the Tac Report", () => {
    const rows = [{ code: "ZZL", name: "A", gacc: "RMCC", status: null, map: null }, { code: "ZZS", name: "B", gacc: "RMCC", status: null, map: null, seatOnly: true }];
    expect(buildTacReport("national", rows, []).groups[0]).toMatchObject({ seatsOpen: false });
    const parked: TacShip = { id: "X-1", reg: "", type: "", daysOff: false, duty: "—", where: "", atBase: "ZZS", near: "ZZS", area: "RMCC", kind: "base", fleet: "lat" };
    const g = buildTacReport("national", rows, [parked]).groups[0];
    expect(g.bases.map((r) => r.base.code)).toEqual(["ZZL"]);
    expect(g).toMatchObject({ seatsOpen: true, aircraft: 1 });
  });
});

describe("jettison points", () => {
  const b = base("ZZJ", { ja: [{ la: 40 + 10 * DEG, lo: -105 }, { la: 40, lo: -105 }], src: "Test list, Jan 1, 2027" });

  it("gives exact distance, bearing, and minutes", () => {
    const [north, same] = jettisonPoints(b);
    expect(north.nm).toBeCloseTo(10, 6);
    expect(north.leg).toBe("10.0 NM · 000°T");
    expect(north.label).toBe("Jettison · ZZJ");
    expect(same.nm).toBe(0);
    expect(baseError(b, [])).toBeNull();
    expect(ddm(40.5, -105.25)).toBe("40°30.0' N 105°15.0' W");
    expect(jettisonPopupHTML(b, north)).toContain("data-jettcopy");
  });

  it("checks far, unsigned, and empty coordinates", () => {
    expect(farJettisonNm({ ...b, ja: [{ la: 40 + 41 * DEG, lo: -105 }] })).toBeCloseTo(41, 6);
    expect(farJettisonNm(b)).toBeNull();
    const cleaned = cleanBase({ ...b, ja: [{ la: 40, lo: 105 }] }) as { base: Base };
    expect(cleaned.base.ja).toEqual([{ la: 40, lo: -105 }]);
    expect(baseError({ ...b, ja: [{ la: 0, lo: 0 }] }, [])).toMatch(/jettison latitude/);
  });

  it("words the card", () => {
    expect(jettisonCardHTML(base("ZZK"), false)).toContain("No jettison area listed");
    expect(jettisonNote(b)).toBe("From Test list, Jan 1, 2027. A point only, with no boundary. Confirm with the base before use.");
    expect(jettisonNote({ ...b, src: "" })).toMatch(/^Source not listed\./);
  });

  it("zooms once and survives refreshes", () => {
    const calls: string[] = [];
    const view = createJettisonView({ draw: (x) => calls.push("draw " + x.c), clear: () => calls.push("clear"), fit: () => calls.push("fit") });
    view.toggle(b);
    view.sync(structuredClone(b));
    view.sync(structuredClone(b));
    expect(calls).toEqual(["draw ZZJ", "fit"]);
    view.toggle(b);
    expect(view.isOn("ZZJ")).toBe(false);
    view.toggle(b);
    view.sync(base("ZZK"));
    expect(view.isOn("ZZJ")).toBe(false);
    view.toggle(b);
    view.sync(null);
    expect(calls.at(-1)).toBe("clear");
  });
});

describe("import preview", () => {
  const raw = { n: "Test New", c: "ZZC", g: "RMCC", la: 41, lo: -106, el: 4000, s: true };

  it("escapes markup in every text field", () => {
    const bad = "<img src=x onerror=alert(1)>";
    for (const key of BASE_TEXT_FIELDS) {
      const file = { src: bad, bases: [{ ...raw, [key]: bad }, { c: "ZZA", [key]: bad }] };
      const html = importHTML(startImport(file, planImport(file, [base("ZZA", { l: true })])));
      expect(html, key).not.toContain("<img");
    }
    expect(logGroupHTML("x", [{ text: bad }], "")).not.toContain("<img");
  });

  it("starts with new checked and changed unchecked, and settles conflicts", () => {
    const file = { bases: [raw, { c: "ZZA", p: "4" }] };
    const state = startImport(file, planImport(file, [base("ZZA", { l: true })]));
    expect(importPicks(state)).toHaveLength(1);
    state.checked.add(1);
    state.conflicts = [
      { key: "ZZC", version: 3, current: {}, mine: {}, changes: [{ key: "p", label: "pits", from: "1", to: "2" }], error: "" },
      { key: "ZZA", version: 4, current: {}, mine: {}, changes: [], error: "" },
    ];
    expect(importHTML(state)).toContain("pits: theirs 1, yours 2");
    state.choice.set("ZZC", true).set("ZZA", false);
    settleConflicts(state);
    expect(importPicks(state)).toEqual([{ record: raw, version: 3 }]);
  });
});

describe("far aircraft on the page", () => {
  const B = basesJson as Base[];
  const t = Date.parse("2026-12-28T01:05:00Z");
  const row = (lat: number, lon: number, ground = false): LastSeenRow => {
    const pl = aircraftPlace(lat, lon, B);
    const place = ground ? "parked off airport" : "lost in the air";
    return { id: "X-1", hex: "aaaaa1", t, lat, lon, alt: ground ? "ground" : 9000, status: place, place, code: pl.code, base: false, zone: pl.zone, region: pl.region };
  };

  it("words far places the same way everywhere", () => {
    const air = row(-33.6, 150.78);
    expect(lastSeenLabel(air)).toBe("Last seen in the air at 33.60 S, 150.78 E, Australia, Dec 28, 1:05 AM UTC");
    expect(lastSeenLabel(row(-33.6, 150.78, true))).toBe("On the ground at 33.60 S, 150.78 E, Australia, last seen Dec 28, 1:05 AM UTC");
    expect(usableForMatching(row(-33.6, 150.78, true), t)).toBe(false);
    expect(liveWords("air", "Airborne", false, aircraftPlace(-33.6, 150.78, B))).toBe("Airborne at 33.60 S, 150.78 E, Australia");
    expect(aircraftPlace(10, 100, B).coords).toBe("10.00 N, 100.00 E");
  });

  it("puts only aircraft within 500 NM in a region", () => {
    const spots: [number, number, boolean][] = [[-33.6, 150.78, false], [21.32, -157.92, false], [36.5, -128.2, true], [33.734, -117.023, true]];
    for (const [la, lo, inside] of spots) expect(!!aircraftPlace(la, lo, B).region).toBe(inside);
    expect(aircraftPlace(21.32, -157.92, B).code).toBe("HNL");
    expect(aircraftPlace(36.5, -128.2, B)).toMatchObject({ code: null, zone: "UTC" });
    const rows = B.map((b) => ({ code: b.c, name: b.n, gacc: b.g, status: null, map: null }));
    const ships: TacShip[] = spots.map(([la, lo], i) => ({ id: "X-" + i, reg: "", type: "", daysOff: false, duty: "—", kind: "nosig", fleet: "lat", ...tacLastSeenPlace(row(la, lo), null, null) }));
    const all = buildTacReport("national", rows, ships);
    expect(all.shipCount).toBe(4);
    expect(all.outside.map((s) => s.id)).toEqual(["X-0", "X-1"]);
    expect(buildTacReport("AKCC", rows, ships).shipCount).toBe(0);
    expect(formatTacReport(all)).toContain("Outside our regions — 2 aircraft\n\tX-0\tLast seen in the air at 33.60 S, 150.78 E, Australia");
  });

  it("words far history legs the same way", () => {
    const limits = { baseNearNm: 3, airportNearNm: 3, airborneNowMs: 600000, legGapMs: 2700000 };
    const [leg] = buildHistoryLegs([{ t: t - 60000, lat: -33.6, lon: 150.78, alt_baro: "ground" }, { t, lat: -33.6, lon: 150.78, alt_baro: 2000 }, { t: t + 44 * 60000, lat: -34.13, lon: 146.96, alt_baro: 9000 }], limits, B);
    expect(legLine(leg, B, limits, t + 86400000, t)).toBe("1:05 AM to 1:49 AM UTC · 33.60 S, 150.78 E, Australia to signal lost at 34.13 S, 146.96 E, Australia · 44 min");
  });

  it("keeps phone numbers out of bundled hazard notes", () => {
    expect(B.filter((b) => /\(?\d{3}\)?[-. ]\s*\d{3}-/.test(b.hz || "")).map((b) => b.c)).toEqual([]);
  });
});
