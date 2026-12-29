import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

function body(name) {
  const start = src.indexOf(`function ${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  return src.slice(start, src.indexOf("\n}\n", start));
}

describe("last seen wiring on the page", () => {
  it("draws Tac Report lines with the shared line and region counts", () => {
    expect(body("tacShipLine")).toContain("tacShipHTML(");
    expect(body("renderTac")).toContain("built.liveCount");
    expect(body("renderTac")).toContain("built.lastSeenCount");
  });

  it("uses the 36 hour limit for matching, supervision, and ETE", () => {
    expect(body("matchStates")).toContain("usableForMatching(");
    for (const name of ["leadFixes", "leadMatchNotes", "supervisionWhere", "supervisionFixes", "supervisionUnused", "vlatOnSceneLine", "eteHTML", "rampHereLabel", "tankerListedAsAvailable"]) {
      expect(body(name), name).toContain("matchStates()");
      expect(body(name), name).not.toContain("fleetStates()");
    }
    for (const name of ["tacRows", "drawMap"]) expect(body(name), name).toContain("fleetStates()");
    expect(body("deckHTML")).toContain("shownStates()");
  });

  it("keeps tanker numbers on one line", () => {
    expect(css).toMatch(/\.tacrep \.tacid\{white-space:nowrap;flex-shrink:0\}/);
  });

  it("does not wait for the last seen list on refresh", () => {
    const refresh = body("refresh");
    expect(refresh).toContain("void lastSeenLoader.load(true)");
    expect(refresh).not.toMatch(/await lastSeenLoader|Promise\.all\(\[[^\]]*lastSeenLoader/);
  });
});
