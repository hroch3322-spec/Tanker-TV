import { describe, expect, it } from "vitest";
import { doiPayCodes } from "../src/lib/paycodes";

describe("doiPayCodes", () => {
  it("builds the four suppression strings for SU5J", () => {
    expect(doiPayCodes("SU5J")).toEqual({
      blm: "LF2000000 HU0000 LFSPSU5J0000",
      fws: "FF.F2000000SU5J0",
      bia: "AF2001010.999900 AFSPSU5J0000.00000",
      nps: "PF200SP85.WW0000",
    });
  });

  it("uppercases a lowercase fire code and does not invent an NPS WBS", () => {
    const codes = doiPayCodes(" su5j ");
    expect(codes?.blm).toBe("LF2000000 HU0000 LFSPSU5J0000");
    expect(codes?.nps).toBe("PF200SP85.WW0000");
    expect(codes?.nps.includes("SU5J")).toBe(false);
  });

  it("returns null when the fire code is missing", () => {
    expect(doiPayCodes(null)).toBeNull();
    expect(doiPayCodes(undefined)).toBeNull();
    expect(doiPayCodes("")).toBeNull();
    expect(doiPayCodes("   ")).toBeNull();
  });
});
