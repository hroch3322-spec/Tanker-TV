import { describe, expect, it } from "vitest";
import type { Tail } from "../types";
import { repairSavedHexes } from "./roster";

function tail(partial: Partial<Tail> & { id: string }): Tail {
  return { r: "", h: "", t: "", o: "", g: 0, v: false, k: "lat", ...partial };
}

describe("saved roster hex repair", () => {
  it("fixes only the old wrong hex when the N-number still matches", () => {
    const saved = [
      tail({ id: "T-40", r: "N470NA", h: "a5c243", o: "kept owner" }),
      tail({ id: "T-41", r: "N471NA", h: "abcdef", o: "edited hex stays" }),
      tail({ id: "T-160", r: "N000XX", h: "ab7165" }),
      tail({ id: "T-167", r: "N635AC", h: "a854a2" }),
    ];
    const result = repairSavedHexes(saved);
    expect(result.changed).toBe(true);
    expect(result.fleet[0]).toMatchObject({ h: "a5c247", o: "kept owner" });
    expect(result.fleet[1].h).toBe("abcdef");
    expect(result.fleet[2].h).toBe("ab7165");
    expect(result.fleet[3].h).toBe("a85052");
  });
});
