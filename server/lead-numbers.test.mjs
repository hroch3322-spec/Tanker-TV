import { describe, expect, it } from "vitest";
import { matchTail } from "../src/lib/roster.ts";
import { compareLeadNumbers, leadSearchBits, seatListName } from "../src/lib/leadPage.mjs";

describe("lead numbers", () => {
  it("names seat-list pilots for the setup picked right now", () => {
    expect(seatListName("L-15", 1, { org: "fs" }, "AB", false)).toBe("Lead 1-5 · AB");
    expect(seatListName("L-15", 3, { org: "blm" }, "", false)).toBe("Lead 1-5");
    expect(seatListName("L-15", 4, { org: "fs" }, "", false)).toBe("Bravo 1-5");
    expect(seatListName("K-3", 4, { org: "blm" }, "CD", false)).toBe("Kilo 3 · CD");
    expect(seatListName("L-15", 4, { org: "contract", flyingFor: "blm" }, "", false)).toBe("Kilo 1-5");
    expect(seatListName("C-7", 7, { org: "cal" }, "", true)).toBe("Charlie 7T");
    expect(["L-15", "L-5", "K-3"].sort(compareLeadNumbers)).toEqual(["K-3", "L-5", "L-15"]);
  });

  it("finds a Lead by call sign, short number, or permanent id", () => {
    const lead = { id: "L-15", r: "N175JA", h: "a36c5c", t: "Leadplane", o: "", k: "lead", leadShow: "Bravo 1-5", hb: "" };
    for (const q of ["Lead 1-5", "Bravo 1-5", "L1-5", "1-5", "L-15", "Kilo 1-5", "N175JA"]) {
      expect(matchTail(q, lead), q).toBe(true);
    }
    expect(matchTail("Lead 1-6", lead)).toBe(false);
    expect(leadSearchBits("L-15", "Bravo 1-5")).toContain("L1-5");
    expect(matchTail("803", { id: "T-803", r: "", h: "", t: "", o: "", k: "lat" })).toBe(true);
  });
});
