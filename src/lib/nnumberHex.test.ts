import { describe, expect, it } from "vitest";
import fleet from "../data/fleet.json";
import { hexForNNumber } from "./nnumberHex";

describe("N-number hex", () => {
  it("matches the FAA Mode S hex for the four corrected aircraft", () => {
    expect(hexForNNumber("N470NA")).toBe("a5c247");
    expect(hexForNNumber("N471NA")).toBe("a5c5fe");
    expect(hexForNNumber("N839AC")).toBe("ab79cc");
    expect(hexForNNumber("N635AC")).toBe("a85052");
  });

  it("matches every U.S. N-number on the bundled roster", () => {
    const bad = [];
    for (const tail of fleet as { id: string; r?: string; h?: string }[]) {
      const reg = String(tail.r || "").toUpperCase();
      if (!/^N[1-9]/.test(reg)) continue;
      const want = hexForNNumber(reg);
      if (!want || want !== String(tail.h || "").toLowerCase()) bad.push(`${tail.id} ${reg} ${tail.h} != ${want}`);
    }
    expect(bad).toEqual([]);
  });
});
