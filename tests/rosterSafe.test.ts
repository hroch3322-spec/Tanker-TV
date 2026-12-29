import { describe, expect, it } from "vitest";
import { esc } from "../src/lib/html";
import { tailError } from "../src/lib/roster";

describe("roster text safety", () => {
  it("escapes an image tag in roster text", () => {
    expect(esc('<img src=x onerror=window.PWN=1>')).toBe("&lt;img src=x onerror=window.PWN=1&gt;");
  });

  it("refuses a tanker number with markup", () => {
    expect(tailError({ id: "<img src=x>", r: "N1", h: "", t: "", o: "", g: 0, v: false, k: "lat" }, [])).toMatch(/letters/);
  });

});
