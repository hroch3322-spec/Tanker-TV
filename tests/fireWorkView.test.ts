import { describe, expect, it } from "vitest";
import { dayFires, fireBoxHTML, fireLabelHTML, fireLineHTML, fireShapes, type LegFire } from "../src/lib/fireWorkView";

const bad = "<img src=x onerror=alert(1)>";
const geometry = { type: "MultiPolygon" as const, coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] };
const fire: LegFire = { items: [{ kind: "drop", text: "Likely dropped · " + bad, names: [bad], why: bad, low: { lat: 0, lon: 0, t: 0, label: bad }, edges: [{ name: bad, at: Date.UTC(2026, 6, 15), geometry }] }] };

describe("fire work on the page", () => {
  it("escapes fire names everywhere", () => {
    for (const html of [fireLineHTML(fire), dayFires([{ fire }]), fireBoxHTML(fire, "UTC"), fireLabelHTML(bad, "edge")]) {
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;img");
    }
  });
  it("shows nothing without an answer and names each fire once", () => {
    expect(fireLineHTML(undefined) + fireBoxHTML(undefined, "UTC") + dayFires([{}])).toBe("");
    expect(fireLineHTML("checking")).toContain("Checking for fires...");
    const one: LegFire = { items: [{ kind: "worked", text: "x", names: ["Bear Creek"], why: "y" }] };
    expect(dayFires([{ fire: one }, { fire: one }])).toBe("Bear Creek");
    expect(fireBoxHTML(one, "UTC")).toContain("Best guess from ADS-B");
    expect(fireShapes(fire, "UTC")[0].label).toContain("Jul 15, 2026");
  });
});
