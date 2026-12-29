import { describe, expect, it } from "vitest";
import type { Base, Tail } from "../src/types";
import { supervisionKind } from "../src/lib/aerial";
import { importHTML, startImport } from "../src/lib/baseImport";
import { destinationBases, eteRowsFor } from "../src/lib/baseTypes";
import { ETE_MODELS, eteRowFor, SEAT_ETE } from "../src/lib/ete";
import { boardCounts, compareIds, filterFleet, homeBaseText, isTanker, parseFilter, reconButtonText } from "../src/lib/fleetFilter";
import { leadNeed, leadRole } from "../src/lib/leadAsm";
import { baseTakes, tankerClass } from "../src/lib/place-rules.mjs";
import { blankBase, blankTail, matchTail } from "../src/lib/roster";
import { cleanTail, planImport, TAIL_TEXT_FIELDS } from "../src/lib/roster-rules.mjs";
import { shapeKey } from "../src/lib/silhouettes";
import { presentCountText, typeCountText, type TacShip } from "../src/lib/tac";

const base = (c: string, x: Partial<Base> = {}): Base => ({ ...blankBase(), n: "Test " + c, c, la: 40, lo: -105, l: false, ...x });
const ship = (x: Partial<Tail>): Tail => ({ ...blankTail(), id: "X-1", ...x });

describe("SEAT and recon", () => {
  const seatBase = base("ZZS", { s: true }), latBase = base("ZZL", { l: true }), none = base("ZZN");
  const seat = ship({ k: "seat", t: "Air Tractor AT-802" });
  const recon = ship({ k: "recon", t: "MD-87 HLCO", nia: true, mf: true });

  it("offers SEATs only SEAT bases", () => {
    expect(isTanker(seat)).toBe(true);
    expect(destinationBases([seatBase, latBase], seat)).toEqual([seatBase]);
    expect(destinationBases([seatBase, latBase], ship({ k: "lat", t: "MD-87" }))).toEqual([latBase]);
    expect(tankerClass(ship({ k: "lat", t: "S-2A" }))).toBe("s2t");
    expect(tankerClass(ship({ k: "lat", t: "S-2T" }))).toBe("s2t");
    expect(tankerClass(ship({ k: "seat", t: "S2R" }))).toBe("seat");
  });

  it("has estimate rows for SEATs", () => {
    expect(eteRowFor(seat)).toMatchObject({ gal: 800, fire: 160, repo: 170, estimate: true });
    expect(eteRowFor(ship({ k: "seat", t: "Thrush S2R-T34" }))).toMatchObject({ gal: 500, fire: 130, repo: 140, estimate: true });
    expect(eteRowsFor([...ETE_MODELS, ...SEAT_ETE], seatBase)).toEqual(SEAT_ETE);
    expect(eteRowsFor([...ETE_MODELS, ...SEAT_ETE], latBase)).toEqual(ETE_MODELS);
  });

  it("treats a Fire Boss as a scooper on floats", () => {
    expect("error" in cleanTail(ship({ k: "seat", t: "Fire Boss" }))).toBe(true);
    expect(tankerClass(ship({ k: "scooper", t: "AT-802" }))).toBe(null);
    expect(shapeKey("AT-802", "", "", true)).toBe("AT8F");
  });

  it("keeps recon out of matching and ETE", () => {
    expect(isTanker(recon)).toBe(false);
    expect(supervisionKind(recon)).toBe(null);
    expect(leadNeed(recon)).toBe(null);
    expect(leadRole(recon)).toBe(null);
    expect(eteRowFor(recon)).toBeUndefined();
    expect(baseTakes(none, recon)).toBe(true);
  });
});

describe("board", () => {
  it("hides recon, counts untracked apart, and words home bases", () => {
    const list = [ship({ id: "A", h: "a00001" }), ship({ id: "B", k: "recon" })];
    expect(filterFleet(list, "all", [], false)).toHaveLength(1);
    expect(filterFleet(list, "recon", [], false)).toHaveLength(1);
    expect(parseFilter("seat")).toBe("seat");
    expect(reconButtonText(74, false)).toBe("Show 74 detection and recon");
    expect(boardCounts(list.map((fl) => ({ fl, c: { code: "nosig" } })))).toMatchObject({ nosig: 1, untracked: 1 });
    const bases = [base("ZZQ", { n: "Pretend" })];
    expect(homeBaseText({ hb: "zzq" }, bases)).toBe("Starts at Pretend (ZZQ)");
    expect(homeBaseText({ hb: "One / Two" }, bases)).toBe("Home base: One / Two");
  });

  it("sorts and finds shared numbers", () => {
    expect(["T-900", "KS T-803", "T-803", "T-99"].sort(compareIds)).toEqual(["T-99", "KS T-803", "T-803", "T-900"]);
    expect([ship({ id: "KS T-803" }), ship({ id: "T-803" })].every((f) => matchTail("803", f))).toBe(true);
  });

  it("shortens Tac counts on the page only", () => {
    const s = (fleet: Tail["k"]) => ({ fleet }) as TacShip;
    expect(presentCountText([s("lat"), s("lat"), s("seat")])).toBe("2 LAT · 1 SEAT");
    expect(presentCountText([])).toBe("No aircraft");
    expect(typeCountText([])).toContain("0 SEAT");
    expect(typeCountText([])).toContain("0 Recon");
  });

  it("escapes markup in the aircraft import preview", () => {
    const bad = "<img src=x onerror=alert(1)>";
    for (const key of TAIL_TEXT_FIELDS) {
      const file = { src: bad, aircraft: [{ id: "X-1", k: "seat", t: "AT-802", [key]: bad }, { id: "X-2", [key]: bad }] };
      const plan = planImport(file, [ship({ id: "X-2" })], {}, "fleet");
      expect(importHTML(startImport(file, plan, "fleet")), key).not.toContain("<img");
    }
  });
});
